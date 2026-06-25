// ─── Quality & FPS Monitor ─────────────────────────────────
interface QualityState { level: 'low' | 'medium' | 'high'; }

function detectQuality(): QualityState {
  const isMobile = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
  const mem = (navigator as any).deviceMemory;
  const low = isMobile || (mem !== undefined && mem <= 4) || navigator.hardwareConcurrency <= 4;
  if (low) return { level: 'low' };
  if (mem !== undefined && mem <= 8) return { level: 'medium' };
  return { level: 'high' };
}

function createFpsMonitor(quality: QualityState, onDegrade: () => void) {
  const el = document.getElementById('fps-display')!;
  const frames: number[] = [];
  let lastTime = performance.now();
  let lowCount = 0;
  return (now: number) => {
    const delta = now - lastTime; lastTime = now;
    const fps = Math.round(1000 / delta);
    frames.push(fps);
    if (frames.length > 30) frames.shift();
    const avg = frames.reduce((a, b) => a + b, 0) / frames.length;
    el.textContent = `${Math.round(avg)} FPS`;
    if (avg < 20 && quality.level !== 'low') { lowCount++; if (lowCount > 5) onDegrade(); }
    else lowCount = 0;
  };
}

const quality = detectQuality();
const badge = document.getElementById('quality-badge')!;
badge.textContent = quality.level === 'high' ? 'HD' : quality.level === 'medium' ? 'SD' : 'ECO';

// ─── Types & State ─────────────────────────────────────────
type GridSize = '4x4' | '4x6' | '6x6';

interface CardData {
  id: number;
  color: string;
  flipped: boolean;
  matched: boolean;
}

interface LeaderboardEntry {
  score: number;
  grid: GridSize;
  moves: number;
  time: number;
  date: string;
}

let cards: CardData[] = [];
let gridSize: GridSize = '4x4';
let flippedIndices: number[] = [];
let moves = 0;
let matches = 0;
let score = 0;
let timer = 0;
let timerInterval: number | null = null;
let gameStarted = false;
let gameOver = false;
let isProcessing = false;

// ─── DOM refs ──────────────────────────────────────────────
const gridEl = document.getElementById('card-grid')!;
const movesDisplay = document.getElementById('moves-display')!;
const timerDisplay = document.getElementById('timer-display')!;
const matchesDisplay = document.getElementById('matches-display')!;
const scoreDisplay = document.getElementById('score-display')!;
const newGameBtn = document.getElementById('new-game-btn')!;
const gameOverEl = document.getElementById('game-over')!;
const finalScoreEl = document.getElementById('final-score')!;
const playAgainBtn = document.getElementById('play-again-btn')!;
const particlesCanvas = document.getElementById('particle-canvas') as HTMLCanvasElement;
const pCtx = particlesCanvas.getContext('2d')!;

// ─── Grid Buttons ──────────────────────────────────────────
document.getElementById('grid-4x4')!.addEventListener('click', () => setGrid('4x4'));
document.getElementById('grid-4x6')!.addEventListener('click', () => setGrid('4x6'));
document.getElementById('grid-6x6')!.addEventListener('click', () => setGrid('6x6'));

function setGrid(size: GridSize) {
  gridSize = size;
  document.querySelectorAll('.grid-btn').forEach(b => b.classList.remove('active'));
  document.getElementById(`grid-${size.replace('x', 'x')}`)!.classList.add('active');
  initGame();
}

// ─── Color Generation ──────────────────────────────────────
function generateColors(count: number): string[] {
  // Generate subtle, similar colors grouped in pairs
  const colors: string[] = [];
  const hueBase = Math.random() * 360;

  for (let i = 0; i < count / 2; i++) {
    const hue = (hueBase + i * (360 / (count / 2))) % 360;
    const sat = 40 + Math.random() * 30;
    const lig = 45 + Math.random() * 25;
    const color = `hsl(${Math.round(hue)}, ${Math.round(sat)}%, ${Math.round(lig)}%)`;
    colors.push(color, color); // Pair
  }

  // Shuffle
  for (let i = colors.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [colors[i], colors[j]] = [colors[j], colors[i]];
  }
  return colors;
}

// ─── Game Init ─────────────────────────────────────────────
function getGridDimensions(size: GridSize): { cols: number; rows: number } {
  switch (size) {
    case '4x4': return { cols: 4, rows: 4 };
    case '4x6': return { cols: 6, rows: 4 };
    case '6x6': return { cols: 6, rows: 6 };
  }
}

function initGame() {
  const { cols, rows } = getGridDimensions(gridSize);
  const total = cols * rows;
  const colorPairs = generateColors(total);
  cards = colorPairs.map((color, i) => ({
    id: i,
    color,
    flipped: false,
    matched: false,
  }));
  flippedIndices = [];
  moves = 0;
  matches = 0;
  score = 0;
  timer = 0;
  gameOver = false;
  gameStarted = false;
  isProcessing = false;
  if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
  gameOverEl.classList.add('hidden');
  renderGrid();
  updateUI();
}

// ─── Render Grid ───────────────────────────────────────────
function renderGrid() {
  const { cols, rows } = getGridDimensions(gridSize);
  gridEl.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
  gridEl.style.gridTemplateRows = `repeat(${rows}, 1fr)`;
  gridEl.innerHTML = '';

  for (let i = 0; i < cards.length; i++) {
    const card = cards[i];
    const cardEl = document.createElement('div');
    cardEl.className = 'card';
    if (card.flipped) cardEl.classList.add('flipped');
    if (card.matched) cardEl.classList.add('matched');
    cardEl.dataset.index = String(i);

    const inner = document.createElement('div');
    inner.className = 'card-inner';

    const front = document.createElement('div');
    front.className = 'card-face card-front';

    const back = document.createElement('div');
    back.className = 'card-face card-back';
    back.style.background = card.color;

    inner.appendChild(front);
    inner.appendChild(back);
    cardEl.appendChild(inner);

    cardEl.addEventListener('click', () => onCardClick(i));
    gridEl.appendChild(cardEl);
  }
}

function updateCardElement(index: number) {
  const cardEl = gridEl.children[index] as HTMLElement;
  if (!cardEl) return;
  const card = cards[index];
  cardEl.classList.toggle('flipped', card.flipped);
  cardEl.classList.toggle('matched', card.matched);
}

// ─── Card Interaction ─────────────────────────────────────
function onCardClick(index: number) {
  if (!gameStarted) {
    gameStarted = true;
    timerInterval = window.setInterval(() => {
      timer++;
      updateUI();
    }, 1000);
  }

  if (isProcessing) return;
  if (gameOver) return;
  const card = cards[index];
  if (card.flipped || card.matched) return;
  if (flippedIndices.length >= 2) return;

  card.flipped = true;
  flippedIndices.push(index);
  updateCardElement(index);

  if (flippedIndices.length === 2) {
    moves++;
    isProcessing = true;
    checkMatch();
    updateUI();
  }
}

function checkMatch() {
  const [i1, i2] = flippedIndices;
  const c1 = cards[i1];
  const c2 = cards[i2];

  if (c1.color === c2.color) {
    // Match!
    c1.matched = true;
    c2.matched = true;
    matches++;
    updateCardElement(i1);
    updateCardElement(i2);

    // Score: faster = more points, fewer moves = more points
    const timeBonus = Math.max(0, 60 - timer);
    const moveBonus = Math.max(0, 30 - moves);
    const matchScore = 100 + timeBonus + moveBonus;
    score += matchScore;

    // Particle burst
    const rect1 = (gridEl.children[i1] as HTMLElement).getBoundingClientRect();
    const contRect = particlesCanvas.parentElement!.getBoundingClientRect();
    spawnParticles(
      rect1.left - contRect.left + rect1.width / 2,
      rect1.top - contRect.top + rect1.height / 2,
      c1.color
    );

    flippedIndices = [];
    isProcessing = false;
    updateUI();

    // Check win
    if (matches === cards.length / 2) {
      endGame();
    }
  } else {
    // No match
    setTimeout(() => {
      cards[i1].flipped = false;
      cards[i2].flipped = false;
      updateCardElement(i1);
      updateCardElement(i2);
      flippedIndices = [];
      isProcessing = false;
    }, 700);
  }
}

// ─── Particle System ──────────────────────────────────────
interface Particle {
  x: number; y: number;
  vx: number; vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

let particles: Particle[] = [];

function resizeParticleCanvas() {
  const rect = particlesCanvas.parentElement!.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  particlesCanvas.width = rect.width * dpr;
  particlesCanvas.height = rect.height * dpr;
  particlesCanvas.style.width = rect.width + 'px';
  particlesCanvas.style.height = rect.height + 'px';
  pCtx.scale(dpr, dpr);
}
resizeParticleCanvas();

function spawnParticles(x: number, y: number, color: string) {
  const count = quality.level === 'high' ? 30 : quality.level === 'medium' ? 20 : 12;
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 1 + Math.random() * 5;
    particles.push({
      x, y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 2,
      life: 1,
      maxLife: 0.5 + Math.random() * 0.6,
      color: Math.random() > 0.3 ? color : '#fff',
      size: 2 + Math.random() * 5,
    });
  }
}

function updateParticles(dt: number) {
  for (const p of particles) {
    p.x += p.vx;
    p.y += p.vy;
    p.vy += 0.08;
    p.life -= dt / p.maxLife;
  }
  particles = particles.filter(p => p.life > 0);
}

function drawParticles() {
  const w = particlesCanvas.width / Math.min(window.devicePixelRatio || 1, 2);
  const h = particlesCanvas.height / Math.min(window.devicePixelRatio || 1, 2);
  pCtx.clearRect(0, 0, w, h);
  for (const p of particles) {
    pCtx.globalAlpha = Math.max(0, p.life);
    pCtx.beginPath();
    pCtx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
    pCtx.fillStyle = p.color;
    pCtx.fill();
  }
  pCtx.globalAlpha = 1;
}

// ─── End Game ─────────────────────────────────────────────
function endGame() {
  gameOver = true;
  if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
  gameOverEl.classList.remove('hidden');
  finalScoreEl.textContent = `Score: ${score}  •  ${moves} moves  •  ${timer}s`;
  saveScore();
  renderLeaderboard();
}

// ─── Leaderboard ──────────────────────────────────────────
function loadScores(): LeaderboardEntry[] {
  try {
    return JSON.parse(localStorage.getItem('colormemory-scores') || '[]');
  } catch { return []; }
}

function saveScore() {
  const scores = loadScores();
  scores.push({
    score,
    grid: gridSize,
    moves,
    time: timer,
    date: new Date().toISOString().slice(0, 10),
  });
  scores.sort((a, b) => b.score - a.score);
  localStorage.setItem('colormemory-scores', JSON.stringify(scores.slice(0, 15)));
}

function renderLeaderboard() {
  const scores = loadScores();
  const list = document.getElementById('leaderboard-list')!;
  list.innerHTML = scores.slice(0, 10).map((s, i) =>
    `<li>${i + 1}. ${s.score} (${s.grid}, ${s.moves}m, ${s.time}s)</li>`
  ).join('');
}

// ─── UI Updates ───────────────────────────────────────────
function updateUI() {
  movesDisplay.textContent = String(moves);
  timerDisplay.textContent = `${timer}s`;
  matchesDisplay.textContent = `${matches}/${cards.length / 2}`;
  scoreDisplay.textContent = String(score);
}

// ─── Game Loop ─────────────────────────────────────────────
let animId = 0;
let lastFrame = 0;
const fpsMonitor = createFpsMonitor(quality, () => {
  if (quality.level === 'high') { quality.level = 'medium'; badge.textContent = 'SD'; }
  else if (quality.level === 'medium') { quality.level = 'low'; badge.textContent = 'ECO'; }
});

function loop(timestamp: number) {
  animId = requestAnimationFrame(loop);
  if (!lastFrame) lastFrame = timestamp;
  const dt = Math.min((timestamp - lastFrame) / 1000, 0.05);
  lastFrame = timestamp;

  fpsMonitor(timestamp);
  updateParticles(dt);
  drawParticles();
}

// ─── Events ───────────────────────────────────────────────
newGameBtn.addEventListener('click', initGame);
playAgainBtn.addEventListener('click', initGame);

// Resize observer
const ro = new ResizeObserver(() => {
  resizeParticleCanvas();
});
ro.observe(particlesCanvas.parentElement!);

// ─── Init ─────────────────────────────────────────────────
initGame();
renderLeaderboard();
animId = requestAnimationFrame(loop);
