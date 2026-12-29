// MRT-2 Rush: the city. Parallax background, passing trains, rain, splashes, debris, vignette.
import { MODE, VIEW_H, STREET_Y, PALETTE as C } from './config.js';
import { state, on } from './state.js';

const FONT = "Impact, Haettenschweiler, 'HelveticaNeue-CondensedBlack', 'Avenir Next Condensed', 'Roboto Condensed', sans-serif-condensed, 'Arial Narrow', Arial, sans-serif";
const PAD = 16; // overdraw at every side: the camera shakes

// ---- runtime state (plain numbers, stepped without a canvas) ----
let bgX = 0, lastScroll = 0;      // own camera: a new run never makes the city jump back
let mood = 0;                     // 0 dusk, 1 rush hour, 2 storm night, then round again
const MOOD_SECONDS = 48;
const DECK_Y = 212, DECK_P = 0.36, NEAR_P = 0.62;
const train = { on: false, x: 0, v: 0, wait: 2, cars: 3 };
const WALKERS = 5;
const walkX = new Float32Array(WALKERS), walkV = new Float32Array(WALKERS);

const FAR_N = 90, NEAR_N = 54;
const farX = new Float32Array(FAR_N), farY = new Float32Array(FAR_N), nearX = new Float32Array(NEAR_N), nearY = new Float32Array(NEAR_N);
const SPL = 30;
const splX = new Float32Array(SPL), splY = new Float32Array(SPL), splT = new Float32Array(SPL).fill(9);
let splNext = 0, splAcc = 0;

const PN = 150; // debris and droplets
const pX = new Float32Array(PN), pY = new Float32Array(PN), pVX = new Float32Array(PN), pVY = new Float32Array(PN), pT = new Float32Array(PN), pLife = new Float32Array(PN),
  pS = new Float32Array(PN), pR = new Float32Array(PN), pVR = new Float32Array(PN), pKind = new Uint8Array(PN), pCol = new Uint8Array(PN); // kind 0 = dead, 1 drop, 2 shard, 3 slipper, 4 spark
let pNext = 0;
const COLORS = ['#e9ecf5', '#2456b8', '#ffcf2e', '#d8342f', '#c9c6da', '#ff7a2f', '#2bb3a3', '#7b3fb5', '#8a5a34', '#ffe9a8'];
const DEBRIS = { turnstile: [4, 7, 2, 0], tricycle: [3, 2, 4, 6], traindoor: [0, 1, 2, 0], jeepney: [3, 2, 4, 1], bus: [0, 6, 3, 2], cable: [5, 2, 9, 9], manhole: [5, 4, 4, 0], barrier: [3, 0, 3, 5] };

function particle(kind, x, y, vx, vy, life, size, col) {
  const i = pNext; pNext = (pNext + 1) % PN;
  pKind[i] = kind; pX[i] = x; pY[i] = y; pVX[i] = vx; pVY[i] = vy; pLife[i] = life; pT[i] = 0; pS[i] = size; pCol[i] = col; pR[i] = Math.random() * 6; pVR[i] = (Math.random() - 0.5) * 16;
}
function burst(n) { return state.settings.lowFps || state.settings.reducedMotion ? n >> 1 : n; }
function onSmash(e) {
  const pal = DEBRIS[e.type] || DEBRIS.turnstile, big = e.type === 'jeepney' || e.type === 'bus' ? 2 : e.type === 'traindoor' ? 1.5 : e.type === 'turnstile' || e.type === 'tricycle' ? 0.9 : 0.5, n = burst((12 * big) | 0), run = state.speed;
  for (let i = 0; i < n; i++) particle(2, e.x + Math.random() * e.w, e.y - Math.random() * e.h, run * 0.55 + Math.random() * 420, -180 - Math.random() * 520, 0.7 + Math.random() * 0.5, 3 + big + Math.random() * (4 + big * 3), pal[i & 3]);
  for (let i = 0; i < n >> 1; i++) particle(1, e.x + Math.random() * e.w * 0.6, e.y - 4, run * 0.4 + Math.random() * 300, -140 - Math.random() * 300, 0.5, 2 + Math.random() * 2.4, 0);
}
function onImpact(e) {
  const pal = DEBRIS[e.type] || DEBRIS.turnstile;
  for (let i = burst(9); i > 0; i--) particle(2, e.x, e.y - 14 - Math.random() * 40, 60 - Math.random() * 300, -120 - Math.random() * 320, 0.6, 3 + Math.random() * 5, pal[i & 3]);
  for (let i = burst(8); i > 0; i--) particle(4, e.x, e.y - 30, Math.cos(i * 0.8) * 330 + state.speed * 0.6, Math.sin(i * 0.8) * 330, 0.22, 3, 2);
}
function onHazard(e) { if (e.type === 'cable') for (let i = burst(10); i > 0; i--) particle(4, e.x + 30, e.y - 12, Math.cos(i * 0.63) * 380 + state.speed * 0.5, Math.sin(i * 0.63) * 380, 0.25, 3, 9); }
function onLand(e) {
  const n = burst(e.flooded ? 8 : 4), up = e.flooded ? 190 : 100;
  for (let i = 0; i < n; i++) particle(1, e.x + (Math.random() - 0.5) * 26, e.y - 1, state.speed * 0.7 + (Math.random() - 0.5) * 300, -50 - Math.random() * up, 0.42, 1.6 + Math.random() * (e.flooded ? 2.8 : 1.4), 0);
}
function onLost(e) {
  if (e.reason === 'fall') return;
  for (let i = burst(5); i > 0; i--) particle(1, e.x, e.y - 18, (Math.random() - 0.4) * 260, -80 - Math.random() * 200, 0.45, 2 + Math.random() * 1.6, 0);
  particle(3, e.x, e.y - 8, state.speed * 0.4 - 60 + Math.random() * 120, -330 - Math.random() * 120, 1.1, 7, Math.random() < 0.5 ? 3 : 6); // one tsinelas left behind
}

export function initWorld() {
  on('smash', onSmash); on('impact', onImpact); on('land', onLand); on('lost', onLost); on('hazard', onHazard);
  on('view', dropArt);
  on('level:surface', (hook) => { hook.paint = paintLight; });
  for (let i = 0; i < FAR_N; i++) { farX[i] = Math.random() * 1300; farY[i] = Math.random() * 560; }
  for (let i = 0; i < NEAR_N; i++) { nearX[i] = Math.random() * 1300; nearY[i] = Math.random() * 560; }
  for (let i = 0; i < WALKERS; i++) { walkX[i] = 120 + i * 290; walkV[i] = (i % 2 ? 1 : -1) * (16 + i * 5); }
}
export function resetWorld() {
  lastScroll = state.scrollX; mood = 0;
  pKind.fill(0); splT.fill(9);
}
function fall(xs, ys, n, vx, vy, dt, W, top) {
  const span = W + 120;
  for (let i = 0; i < n; i++) {
    let x = xs[i] + vx * dt, y = ys[i] + vy * dt;
    if (y > VIEW_H + 20) { y = top - 30 - Math.random() * 40; x = Math.random() * span - 40; }
    if (x < -60) x += span; else if (x > W + 60) x -= span;
    xs[i] = x; ys[i] = y;
  }
}
export function updateWorld(dt) {
  const W = state.view.w, top = state.view.top, d = state.scrollX - lastScroll;
  lastScroll = state.scrollX;
  if (d > 0 && d < 200) bgX += d;
  if (state.mode === MODE.PLAYING) mood += dt / MOOD_SECONDS;
  const move = d > 0 && d < 200 ? d : 0, calm = state.settings.reducedMotion ? 0.55 : 1;

  if (train.on) {
    train.x += train.v * dt - move * DECK_P;
    if (train.x > W + 80 || train.x < -train.cars * CAR_W - 80) { train.on = false; train.wait = 4 + Math.random() * 6; }
  } else if ((train.wait -= dt) <= 0) {
    const right = Math.random() < 0.5;
    train.on = true; train.cars = 4; train.v = right ? 330 : -150; train.x = right ? -4 * CAR_W - 60 : W + 60;
  }
  for (let i = 0; i < WALKERS; i++) {
    walkX[i] += walkV[i] * dt - move * NEAR_P;
    if (walkX[i] < -60) walkX[i] += W + 160; else if (walkX[i] > W + 100) walkX[i] -= W + 160;
  }
  const slant = -210 - state.speed * 0.35;
  fall(farX, farY, FAR_N, slant * 0.6 * calm, 820 * calm, dt, W, top);
  fall(nearX, nearY, NEAR_N, slant * calm, 1320 * calm, dt, W, top);

  for (let i = 0; i < SPL; i++) splT[i] += dt;
  splAcc += dt * (state.settings.lowFps || state.settings.reducedMotion ? 26 : 70);
  const ps = state.platforms;
  while (splAcc > 1) {
    splAcc--;
    if (!ps.length) continue;
    const p = ps[(Math.random() * ps.length) | 0], l = Math.max(p.x, state.scrollX), r = Math.min(p.x + p.w, state.scrollX + W);
    if (r <= l) continue;
    splX[splNext] = l + Math.random() * (r - l); splY[splNext] = p.y - 7 + Math.random() * 14; splT[splNext] = 0; splNext = (splNext + 1) % SPL;
  }
  for (let i = 0; i < PN; i++) {
    if (!pKind[i]) continue;
    pT[i] += dt;
    if (pT[i] > pLife[i]) { pKind[i] = 0; continue; }
    if (pKind[i] !== 4) pVY[i] += 1500 * dt;
    pX[i] += pVX[i] * dt; pY[i] += pVY[i] * dt; pR[i] += pVR[i] * dt;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Art: painted once per view size
// ---------------------------------------------------------------------------------------------------------------
let res = 0, artTop = 0;
const art = [];
const SKY = [
  ['#2c2360', '#55418f', '#b06f9c', '#f2a878'],
  ['#241d52', '#45367f', '#8d5c98', '#d98a80'],
  ['#171338', '#2d2664', '#574590', '#8f6b9c'],
];
const skyGrad = [null, null, null];
function dropArt() {
  const r = Math.min(2, Math.max(0.75, state.view.scale * state.view.dpr));
  if (Math.abs(r - res) > 0.01 || Math.abs(artTop - state.view.top) > 1) { res = r; artTop = state.view.top; art.length = 0; skyGrad[0] = skyGrad[1] = skyGrad[2] = null; }
}
function canvas(w, h, k = res) {
  const cv = document.createElement('canvas'); cv.width = Math.ceil(w * k); cv.height = Math.ceil(h * k);
  const c = cv.getContext('2d'); c.scale(k, k); c.lineJoin = 'round'; c.lineCap = 'round';
  return [cv, c];
}
/** A strip that repeats every `period` px. Painted three times over so whatever crosses an edge comes back on the other side. */
function layer(slot, period, y0, y1, paint, haze) {
  const [cv, c] = canvas(period + 2, y1 - y0);
  c.translate(0, -y0);
  for (let k = -1; k <= 1; k++) { c.save(); c.translate(k * period, 0); paint(c, period, y0); c.restore(); }
  if (haze) { c.globalCompositeOperation = 'source-atop'; c.fillStyle = haze; c.fillRect(-2, y0, period + 6, y1 - y0); } // distance flattens contrast
  return (art[slot] = { cv, w: cv.width / res, h: cv.height / res, period, y: y0 });
}
/** The clouds are translucent, so an overlap would show as a line: exact device-pixel period, no overlap, snapped position. */
function cloudLayer(period, y0, y1) {
  const cols = Math.round(period * res), per = cols / res, [cv, c] = canvas(per, y1 - y0);
  c.translate(0, -y0); c.scale(per / period, 1);
  paintClouds(c, period, y0);
  return (art[0] = { cv, w: per, h: cv.height / res, period: per, y: y0 });
}
function drawClouds(ctx, l, off) {
  for (let x = -Math.round((off % l.period) * res) / res; x < state.view.w + PAD; x += l.period) ctx.drawImage(l.cv, 0, 0, Math.round(l.w * res), l.cv.height, x, l.y, l.w, l.h);
}
function drawLayer(ctx, l, off) {
  const o = off % l.period;
  for (let x = -o - (o < PAD ? l.period : 0); x < state.view.w + PAD; x += l.period) if (x + l.w > -PAD) ctx.drawImage(l.cv, x, l.y, l.w, l.h);
}
function sprite(slot, w, h, ox, oy, paint, a) {
  const [cv, c] = canvas(w, h); c.translate(ox, oy); paint(c, a);
  return (art[slot] = { cv, w: cv.width / res, h: cv.height / res, ox, oy });
}
const blit = (ctx, s, x, y) => ctx.drawImage(s.cv, x - s.ox, y - s.oy, s.w, s.h);
function rnd(n) { const x = Math.sin(n * 91.7 + 3.1) * 43758.5453; return x - Math.floor(x); }
const box = (c, x, y, w, h, f) => { c.fillStyle = f; c.fillRect(x, y, w, h); };
function glow(c, x, y, r, rgb, a) {
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(0.35, `rgba(${rgb},${a * 0.42})`); g.addColorStop(1, `rgba(${rgb},0)`);
  c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
}

// Heavy rain clouds hanging from the top, in three flat bands with scalloped undersides.
function paintClouds(c, P, top) {
  const bands = [[196, 9, '#5a4790', 0.42], [128, 7, '#3d3170', 0.62], [58, 6, '#2a2154', 0.8]];
  for (let b = 0; b < 3; b++) {
    const [y, n, col, a] = bands[b], w = P / n;
    c.globalAlpha = a; c.fillStyle = col; c.beginPath(); c.moveTo(-3, top - 2); c.lineTo(-3, y + (rnd(b * 20) - 0.5) * 34);
    for (let i = 0; i < n; i++) {
      const lift = (rnd(b * 20 + i) - 0.5) * 34, next = i === n - 1 ? (rnd(b * 20) - 0.5) * 34 : (rnd(b * 20 + i + 1) - 0.5) * 34;
      const x = i * w;
      if (i === 0) c.lineTo(0, y + lift);
      c.bezierCurveTo(x + w * 0.06, y + lift + 34, x + w * 0.42, y + lift + 40, x + w * 0.5, y + lift + 14);
      c.bezierCurveTo(x + w * 0.6, y + lift + 34, x + w * 0.94, y + next + 30, x + w, y + next);
    }
    c.lineTo(P + 3, y + (rnd(b * 20) - 0.5) * 34); c.lineTo(P + 3, top - 2); c.closePath(); c.fill();
  }
  c.globalAlpha = 1;
}
function paintSkyline(c, P) {
  const N = 19;
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < N; i++) {
    const k = i + pass * 50, w = 52 + rnd(k) * 54, x = (i * P) / N + pass * 30, h = (pass ? 50 : 92) + rnd(k + 9) * (pass ? 70 : 120), y = 440 - h;
    c.fillStyle = pass ? '#5b4a8c' : '#6b5899';
    c.fillRect(x, y, w, h + 20);
    const t = rnd(k + 5);
    if (t > 0.75) c.fillRect(x + w * 0.3, y - 14, w * 0.4, 15); else if (t > 0.55) c.fillRect(x + w * 0.5 - 1, y - 34, 2.4, 35); else if (t < 0.18) { c.beginPath(); c.moveTo(x, y + 1); c.lineTo(x + w, y - 24); c.lineTo(x + w, y + 1); c.fill(); }
    c.fillStyle = pass ? 'rgba(255,205,140,.30)' : 'rgba(255,214,170,.2)';
    for (let r = 0; r < h / 13; r++) for (let q = 0; q < w / 11 - 1; q++) if (rnd(k * 31 + r * 7 + q * 3) > 0.72) c.fillRect(x + 6 + q * 11, y + 8 + r * 13, 4.5, 5.5);
  }
  const g = c.createLinearGradient(0, 300, 0, 452); g.addColorStop(0, 'rgba(178,126,160,0)'); g.addColorStop(1, 'rgba(178,126,160,.42)'); c.fillStyle = g; c.fillRect(0, 300, P, 160);
}
const SHOPS = ['LUGAW', 'KAPE', 'LOAD DITO', 'SIOMAI', 'BOTIKA', 'TAPSI', 'PARES'];
function paintBlocks(c, P) {
  const N = 12, cols = ['#41356f', '#493a78', '#3b3169', '#45386f'];
  for (let i = 0; i < N; i++) {
    const w = P / N + 8, x = (i * P) / N, h = 120 + rnd(i + 70) * 165, y = 452 - h, f = cols[i % 4];
    box(c, x, y, w, h + 6, f); box(c, x - 3, y, w + 6, 6, '#564688'); box(c, x + w - 13, y + 6, 13, h, 'rgba(22,16,48,.2)');
    if (rnd(i + 3) > 0.5) { box(c, x + 18, y - 22, 26, 17, '#372d62'); box(c, x + 21, y - 5, 3, 6, '#372d62'); box(c, x + 38, y - 5, 3, 6, '#372d62'); }
    else { box(c, x + w * 0.6, y - 30, 2.4, 31, '#372d62'); box(c, x + w * 0.6 - 9, y - 24, 20, 2, '#372d62'); box(c, x + w * 0.6 - 6, y - 17, 14, 2, '#372d62'); }
    const cw = 21, nx = Math.floor((w - 26) / cw), ny = Math.floor((h - 78) / 25), ox = (w - 6 - nx * cw) / 2;
    for (let r = 0; r < ny; r++) for (let q = 0; q < nx; q++) {
      const v = rnd(i * 97 + r * 13 + q * 5), wx = x + ox + q * cw + 4, wy = y + 18 + r * 25;
      box(c, wx, wy, 12, 14, v > 0.7 ? '#c08a62' : v > 0.6 ? '#85739f' : '#2f2658');
      if (v > 0.7) { box(c, wx, wy, 12, 4, '#cf9f72'); if (v > 0.9) box(c, wx + 4, wy + 5, 5, 9, '#7b5650'); }
      if (v < 0.13) { box(c, wx + 1, wy + 12, 11, 7, '#5b4c86'); }
    }
    // ground floor shop with awning
    const sy = 452 - 46, a = ['#8c4a68', '#4b7384', '#8a6a4a', '#5d4f9a'][i % 4];
    box(c, x + 8, sy, w - 22, 46, '#2b2250'); box(c, x + 12, sy + 14, w - 30, 32, i % 3 ? '#a87650' : '#40346c'); box(c, x + 12, sy + 14, w - 30, 9, i % 3 ? '#cf9a63' : '#4b3e7a');
    c.fillStyle = a; c.beginPath(); c.moveTo(x + 8, sy); c.lineTo(x + w - 14, sy); c.lineTo(x + w - 7, sy + 13); c.lineTo(x + 1, sy + 13); c.fill();
    c.fillStyle = 'rgba(255,240,230,.16)'; for (let q = 0; q < 5; q++) c.fillRect(x + 10 + q * ((w - 22) / 5), sy, (w - 22) / 10, 13);
    if (i % 2) { box(c, x + 22, sy - 19, w - 50, 16, '#33295c'); c.font = `12px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#d3a56c'; c.fillText(SHOPS[(i >> 1) % SHOPS.length], x + w / 2 - 3, sy - 10.5, w - 56); }
  }
  const g = c.createLinearGradient(0, 330, 0, 456); g.addColorStop(0, 'rgba(104,78,142,0)'); g.addColorStop(1, 'rgba(104,78,142,.5)'); c.fillStyle = g; c.fillRect(0, 330, P, 130);
}
function paintViaduct(c, P) {
  for (let i = 0; i < 2; i++) {
    const x = (i + 0.5) * (P / 2);
    c.fillStyle = '#4a3f77'; c.beginPath(); c.moveTo(x - 62, DECK_Y + 18); c.lineTo(x + 62, DECK_Y + 18); c.lineTo(x + 58, DECK_Y + 30); c.quadraticCurveTo(x + 18, DECK_Y + 38, x + 17, DECK_Y + 66); c.lineTo(x + 17, 456); c.lineTo(x - 17, 456); c.lineTo(x - 17, DECK_Y + 66); c.quadraticCurveTo(x - 18, DECK_Y + 38, x - 58, DECK_Y + 30); c.fill();
    box(c, x - 17, DECK_Y + 60, 9, 200, '#5a4d8a'); box(c, x + 9, DECK_Y + 60, 8, 200, '#3e3467');
    box(c, x - 17, DECK_Y + 96, 34, 15, '#5f3d92');
  }
  box(c, 0, DECK_Y, P, 21, '#554982'); box(c, 0, DECK_Y - 9, P, 10, '#655894'); box(c, 0, DECK_Y - 9, P, 2, '#8a7cb8'); box(c, 0, DECK_Y + 17, P, 5, '#3e3467');
  for (let i = 0; i < 8; i++) box(c, i * (P / 8) + 20, DECK_Y - 8, 1.5, 28, 'rgba(34,26,66,.4)');
  c.strokeStyle = '#4a3f77'; c.lineWidth = 3;
  for (let i = 0; i < 2; i++) { const x = i * (P / 2) + 20; c.beginPath(); c.moveTo(x, DECK_Y - 8); c.lineTo(x, DECK_Y - 68); c.lineTo(x + 26, DECK_Y - 68); c.stroke(); }
  c.lineWidth = 1.4; c.beginPath(); c.moveTo(0, DECK_Y - 62); c.lineTo(P, DECK_Y - 62); c.stroke();
}
const CAR_W = 176;
function paintCar(c, end) { // a passing train car, lit and packed
  c.fillStyle = '#908cb4'; c.beginPath(); c.roundRect(1, 0, CAR_W - 3, 43, end ? [5, 15, 4, 3] : 4); c.fill();
  box(c, 1, 27, CAR_W - 3, 7, '#4a5c9a'); box(c, 3, 0, CAR_W - 18, 3, '#a5a1c6'); box(c, 1, 39, CAR_W - 3, 4, '#6d6992');
  for (let i = 0; i < 4; i++) {
    const x = 9 + i * 42; box(c, x, 8, 24, 16, '#d3a980'); c.fillStyle = '#6d4d62';
    for (let h = 0; h < 4; h++) { c.beginPath(); c.arc(x + 4 + h * 5.6, 18 + (h % 2) * 2, 3.7, 0, 7); c.fill(); }
    if (i < 3) { box(c, x + 27, 6, 13, 33, '#7f7aa6'); box(c, x + 29, 9, 9, 13, '#c39c7c'); }
  }
  if (end) { box(c, CAR_W - 14, 8, 10, 14, '#56689c'); }
}
function lampAt(c, x) {
  box(c, x - 3, 208, 6, 250, '#372d62'); box(c, x - 6, 436, 12, 22, '#372d62');
  c.strokeStyle = '#372d62'; c.lineWidth = 5; c.beginPath(); c.moveTo(x, 212); c.quadraticCurveTo(x + 4, 192, 0 + x + 34, 192); c.stroke();
  c.fillStyle = '#4b3e7a'; c.beginPath(); c.roundRect(x + 24, 188, 34, 8, 4); c.fill();
  // the cone of light, with rain in it
  const g = c.createLinearGradient(0, 196, 0, 452); g.addColorStop(0, 'rgba(255,193,99,.2)'); g.addColorStop(1, 'rgba(255,193,99,.03)');
  c.fillStyle = g; c.beginPath(); c.moveTo(x + 28, 196); c.lineTo(x + 54, 196); c.lineTo(x + 132, 452); c.lineTo(x - 50, 452); c.fill();
  glow(c, x + 41, 198, 92, '255,184,100', 0.4); box(c, x + 28, 195, 26, 4, '#f0cf95');
}
function silhouette(c, x, y, s, um, col) {
  c.save(); c.translate(x, y); c.scale(s, s); c.fillStyle = col;
  c.beginPath(); c.arc(0, -46, 7.5, 0, 7); c.fill(); c.beginPath(); c.roundRect(-9, -39, 18, 25, 6); c.fill(); c.fillRect(-7, -17, 5.6, 18); c.fillRect(1.4, -17, 5.6, 18);
  c.fillRect(8, -62, 1.8, 32);
  c.fillStyle = um; c.beginPath(); c.moveTo(-20, -58); c.quadraticCurveTo(-16, -80, 8, -81); c.quadraticCurveTo(32, -80, 37, -58); c.quadraticCurveTo(27, -63, 18, -58); c.quadraticCurveTo(8, -63, -1, -58); c.quadraticCurveTo(-10, -63, -20, -58); c.fill();
  c.restore();
}
const LAMPS = 3, NEAR_PERIOD = 1650;
function paintNear(c, P) {
  const step = P / LAMPS;
  // tangled power lines, pole to pole
  for (let i = 0; i < LAMPS; i++) {
    const a = i * step + 300, b = a + step;
    c.strokeStyle = '#2f2658';
    for (let q = 0; q < 8; q++) { const y0 = 128 + (q % 4) * 9, sag = 22 + rnd(i * 9 + q) * 46; c.lineWidth = 1.2 + (q % 3) * 0.6; c.beginPath(); c.moveTo(a, y0); c.quadraticCurveTo((a + b) / 2, y0 + sag, b, 128 + ((q * 3) % 4) * 9); c.stroke(); }
    box(c, a - 4, 104, 8, 350, '#30275a'); box(c, a - 26, 126, 52, 5, '#30275a'); box(c, a - 20, 143, 40, 4, '#30275a'); box(c, a + 6, 152, 15, 24, '#3d3368');
    c.lineWidth = 1.7; for (let q = 0; q < 4; q++) { c.beginPath(); c.ellipse(a - 9 + q * 2, 168 + q * 4, 11 + q * 3, 13 + q * 2, 0.4 * q, 0, 7); c.stroke(); }
  }
  // station fence and wet pavement
  box(c, 0, 422, P, 3, '#392f66'); for (let i = 0; i < 66; i++) box(c, i * 25 + 5, 404, 2.6, 42, '#392f66'); box(c, 0, 405, P, 3.6, '#443977');
  const g = c.createLinearGradient(0, 438, 0, 470); g.addColorStop(0, '#4b4077'); g.addColorStop(1, '#372e60'); c.fillStyle = g; c.fillRect(0, 438, P, 40); box(c, 0, 438, P, 1.6, '#7567a4');
  for (let i = 0; i < 9; i++) silhouette(c, 70 + i * 183 + rnd(i) * 60, 444, 0.86 + rnd(i + 4) * 0.14, ['#52457f', '#5d4877', '#4a4f80', '#574a80'][i % 4], '#30275a');
  for (let i = 0; i < LAMPS; i++) lampAt(c, i * step + 60);
}
const TINT = ['255,190,104', '236,160,104', '206,206,246']; // lamp, shop front, train
function paintStrip(c, i) { // one broken piece of a reflection: soft ends, flat
  const g = c.createLinearGradient(-20, 0, 20, 0); g.addColorStop(0, `rgba(${TINT[i]},0)`); g.addColorStop(0.35, `rgba(${TINT[i]},.8)`); g.addColorStop(0.65, `rgba(${TINT[i]},.8)`); g.addColorStop(1, `rgba(${TINT[i]},0)`);
  c.fillStyle = g; c.beginPath(); c.ellipse(0, 0, 20, 1.9, 0, 0, 7); c.fill();
}
function paintPool(c) { // lamp light lying on whatever is below it
  c.scale(1, 0.115); const g = c.createRadialGradient(0, 0, 0, 0, 0, 104); g.addColorStop(0, 'rgba(255,206,130,.55)'); g.addColorStop(0.5, 'rgba(255,184,96,.24)'); g.addColorStop(1, 'rgba(255,184,96,0)');
  c.fillStyle = g; c.fillRect(-106, -106, 212, 212);
}
const FG_EVERY = 1150, FG_P = 1.45;
function paintRail(c) { c.fillStyle = '#140e28'; c.fillRect(0, 4, 330, 6); c.fillRect(0, 22, 330, 4); for (let i = 0; i < 9; i++) c.fillRect(6 + i * 39, 4, 6, 60); c.fillStyle = '#3a2f60'; c.fillRect(0, 4, 330, 1.5); }
function paintTops(c) { // umbrellas passing right in front of the camera
  for (let i = 0; i < 3; i++) {
    const x = 62 + i * 92, y = 6 + (i % 2) * 8;
    c.fillStyle = i % 2 ? '#1d1538' : '#140e28'; c.beginPath(); c.moveTo(x - 60, y + 52); c.quadraticCurveTo(x - 46, y + 2, x, y); c.quadraticCurveTo(x + 46, y + 2, x + 60, y + 52); c.fill(); c.fillRect(x - 1.5, y - 5, 3, 7);
    c.strokeStyle = '#3a2f60'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(x - 40, y + 14); c.quadraticCurveTo(x - 22, y + 1, x, y); c.stroke();
  }
}
function paintVignette(c) {
  const g = c.createRadialGradient(120, 66, 62, 120, 66, 152); g.addColorStop(0, 'rgba(14,9,34,0)'); g.addColorStop(1, 'rgba(14,9,34,.5)'); c.fillStyle = g; c.fillRect(0, 0, 240, 135);
}
function skyFill(ctx, i, top) {
  if (!skyGrad[i]) { const g = ctx.createLinearGradient(0, top, 0, 400); g.addColorStop(0, SKY[i][0]); g.addColorStop(0.38, SKY[i][1]); g.addColorStop(0.7, SKY[i][2]); g.addColorStop(1, SKY[i][3]); skyGrad[i] = g; }
  ctx.fillStyle = skyGrad[i]; ctx.fillRect(-PAD, top - PAD, state.view.w + PAD * 2, 470 - top + PAD);
}

export function drawBackground(ctx) {
  if (!res) dropArt();
  const W = state.view.w, top = state.view.top;
  const m = mood % 3, a = m | 0, f = Math.max(0, Math.min(1, (m - a - 0.7) / 0.3)); // hold, then cross-fade
  skyFill(ctx, a, top);
  if (f > 0) { ctx.globalAlpha = f; skyFill(ctx, (a + 1) % 3, top); ctx.globalAlpha = 1; }
  drawLayer(ctx, art[1] || layer(1, 1300, 180, 460, paintSkyline, 'rgba(122,92,150,.38)'), bgX * 0.07);
  drawClouds(ctx, art[0] || cloudLayer(1500, top - PAD, 250), PAD + bgX * 0.03 + state.time * (state.settings.reducedMotion ? 0 : 5));
  drawLayer(ctx, art[2] || layer(2, 1560, 120, 458, paintBlocks, 'rgba(88,70,132,.36)'), bgX * 0.18);
  if (train.on) {
    for (let i = 0; i < train.cars; i++) {
      const x = train.x + i * CAR_W, end = i === train.cars - 1;
      if (x > W + PAD || x < -CAR_W - PAD) continue;
      const s = end ? art[4] || sprite(4, CAR_W, 46, 0, 0, paintCar, true) : art[3] || sprite(3, CAR_W, 46, 0, 0, paintCar, false);
      blit(ctx, s, x, DECK_Y - 50);
      ctx.fillStyle = (state.time * 2.4) % 1 < 0.5 ? '#d8b25a' : '#7d6c58';
      for (let q = 0; q < 3; q++) ctx.fillRect(x + 40.5 + q * 42, DECK_Y - 47.5, 5, 2.6);
    }
  }
  drawLayer(ctx, art[5] || layer(5, 640, DECK_Y - 72, 458, paintViaduct, 'rgba(80,66,124,.22)'), bgX * DECK_P);
  drawLayer(ctx, art[6] || layer(6, NEAR_PERIOD, 96, 476, paintNear), bgX * NEAR_P);
  const w = art[7] || sprite(7, 64, 92, 24, 86, walkerPaint);
  for (let i = 0; i < WALKERS; i++) blit(ctx, w, walkX[i], 447 - Math.abs(Math.sin(state.time * 5 + i)) * 2);
  ctx.fillStyle = '#1b1433'; ctx.fillRect(-PAD, 470, W + PAD * 2, VIEW_H - 470 + PAD);
}
function walkerPaint(c) { silhouette(c, 0, 0, 0.98, '#564883', '#30275a'); }

function rain(ctx, xs, ys, n, dx, dy, w, color) {
  ctx.beginPath();
  for (let i = 0; i < n; i++) { ctx.moveTo(xs[i], ys[i]); ctx.lineTo(xs[i] - dx, ys[i] - dy); }
  ctx.lineWidth = w; ctx.strokeStyle = color; ctx.stroke();
}
// ---- light on the ground. level.js calls this after its surfaces and before its obstacles, so nothing in play is ever washed out ----
const STREET_TILE = 480, WET_FROM = 30, WET_TO = 290; // the glossy part of each dry-street tile, as painted in level.js
function surfaceUnder(wx) { // highest surface that a lamp at world x shines on
  const ps = state.platforms; let best = null;
  for (let i = 0; i < ps.length; i++) { const p = ps[i]; if (wx >= p.x && wx <= p.x + p.w && (!best || p.y < best.y)) best = p; }
  return best;
}
function wetness(wx) { // 0 dry .. 1 flooded, for street level only
  const p = surfaceUnder(wx);
  if (!p || p.tier) return 0;
  if (wx - p.x < 26 || p.x + p.w - wx < 26) return 0;
  if (p.flooded) return 1;
  const u = ((wx % STREET_TILE) + STREET_TILE) % STREET_TILE;
  return Math.max(0, Math.min(1, Math.min(u - WET_FROM, WET_TO - u) / 30)) * 0.62;
}
function reflect(ctx, x, tint, power, strips, wide) {
  const w = wetness(x + state.scrollX) * power;
  if (w < 0.04) return;
  const s = art[10 + tint] || sprite(10 + tint, 42, 6, 21, 3, paintStrip, tint), t = state.settings.reducedMotion ? 0 : state.time;
  ctx.globalAlpha = w;
  for (let i = 0; i < strips; i++) {
    const k = wide * (1 - i * 0.11 + Math.sin(t * 2.1 + i * 1.9 + tint) * 0.1);
    ctx.drawImage(s.cv, x + Math.sin(t * 1.3 + i * 2.4) * (1 + i * 0.7) - 21 * k, STREET_Y - 10 + i * 4.7, 42 * k, 6);
  }
}
function paintLight(ctx) {
  if (!res) dropArt();
  const W = state.view.w, sx = state.scrollX, step = NEAR_PERIOD / LAMPS;
  const pool = art[8] || sprite(8, 212, 25, 106, 12.5, paintPool);
  for (let x = 101 - ((bgX * NEAR_P) % step) - step; x < W + 110; x += step) {
    if (x < -110) continue;
    const p = surfaceUnder(x + sx);
    if (p) { // cut the pool where the surface stops
      const l = Math.max(x - 106, p.x - sx), r = Math.min(x + 106, p.x + p.w - sx);
      if (r > l) ctx.drawImage(pool.cv, (l - x + 106) * res, 0, (r - l) * res, pool.cv.height, l, p.y - 10.5, r - l, p.tier ? 20 : 25);
    }
    reflect(ctx, x, 0, 1, 5, 1.15);
  }
  if (!state.settings.lowFps) {
    const N = 12, P = 1560, off = (bgX * 0.18) % P;
    for (let k = 0; k < 2; k++) for (let i = 0; i < N; i++) if (i % 3) { const x = k * P + ((i + 0.5) * P) / N - off; if (x > -30 && x < W + 30) reflect(ctx, x, 1, 0.6, 4, 0.95); }
    if (train.on) for (let i = 0; i < train.cars; i++) for (let q = 0; q < 2; q++) { const x = train.x + i * CAR_W + 46 + q * 84; if (x > -30 && x < W + 30) reflect(ctx, x, 2, 0.42, 3, 0.8); }
  }
  ctx.globalAlpha = 1;
}
function drawNearProps(ctx, W) { // dark shapes sliding past faster than the play plane, bottom 28px only
  if (state.settings.reducedMotion || state.mode === MODE.MENU) return;
  const cam = bgX * FG_P;
  for (let n = Math.floor((cam - 340) / FG_EVERY); n * FG_EVERY < cam + W; n++) {
    const h = rnd(n + 11);
    if (h > 0.62) continue;
    const x = n * FG_EVERY + h * 500 - cam;
    if (x > W + PAD || x < -340) continue;
    const s = h < 0.3 ? art[13] || sprite(13, 330, 56, 0, 0, paintRail) : art[14] || sprite(14, 310, 56, 0, 0, paintTops);
    blit(ctx, s, x, VIEW_H - 28);
  }
}
function drawParticles(ctx) {
  const sx = state.scrollX;
  let drops = false;
  ctx.fillStyle = '#d6ecff'; ctx.beginPath();
  for (let i = 0; i < PN; i++) if (pKind[i] === 1) { const r = pS[i] * (1 - pT[i] / pLife[i] * 0.6), x = pX[i] - sx; ctx.moveTo(x + r, pY[i]); ctx.arc(x, pY[i], r, 0, 7); drops = true; }
  if (drops) ctx.fill();
  ctx.strokeStyle = C.ink; ctx.lineWidth = 1.6;
  for (let i = 0; i < PN; i++) {
    const k = pKind[i];
    if (k < 2) continue;
    const x = pX[i] - sx, y = pY[i], left = 1 - pT[i] / pLife[i], s = pS[i] * Math.min(1, left * 3), co = Math.cos(pR[i]), si = Math.sin(pR[i]);
    ctx.fillStyle = COLORS[pCol[i]]; ctx.beginPath();
    if (k === 4) { const u = pVX[i] - state.speed * 0.5, l = 0.045 * left; ctx.moveTo(x, y); ctx.lineTo(x + u * l, y + pVY[i] * l); ctx.lineWidth = 3.4; ctx.strokeStyle = COLORS[pCol[i]]; ctx.stroke(); ctx.strokeStyle = C.ink; ctx.lineWidth = 1.6; continue; }
    if (k === 3) { ctx.ellipse(x, y, s * 1.35, s * 0.55, pR[i], 0, 7); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.moveTo(x + co * s * 0.9, y + si * s * 0.9); ctx.lineTo(x - si * s * 0.5, y + co * s * 0.5); ctx.moveTo(x + co * s * 0.9, y + si * s * 0.9); ctx.lineTo(x + si * s * 0.5, y - co * s * 0.5); ctx.stroke(); continue; }
    const a = s, b = s * 0.55;
    ctx.moveTo(x + co * a - si * b, y + si * a + co * b); ctx.lineTo(x - co * a - si * b, y - si * a + co * b); ctx.lineTo(x - co * a * 0.6 + si * b, y - si * a * 0.6 - co * b); ctx.lineTo(x + co * a + si * b, y + si * a - co * b); ctx.closePath(); ctx.fill(); ctx.stroke();
  }
}
export function drawForeground(ctx) {
  if (!res) dropArt();
  const W = state.view.w, top = state.view.top, low = state.settings.lowFps || state.settings.reducedMotion, sx = state.scrollX;
  let any = false; ctx.beginPath();
  for (let i = 0; i < SPL; i++) {
    const t = splT[i] / 0.26;
    if (t >= 1) continue;
    const x = splX[i] - sx, y = splY[i], r = 2 + t * 6, u = 8 * t * (1 - t) * 3; any = true;
    ctx.moveTo(x - r, y - u); ctx.lineTo(x - r * 0.4, y); ctx.moveTo(x + r, y - u); ctx.lineTo(x + r * 0.4, y); ctx.moveTo(x, y - u * 1.5); ctx.lineTo(x, y - u * 0.7);
  }
  if (any) { ctx.lineWidth = 1.5; ctx.lineCap = 'round'; ctx.strokeStyle = 'rgba(222,238,255,.7)'; ctx.stroke(); }
  drawParticles(ctx);
  drawNearProps(ctx, W);

  const slant = (210 + state.speed * 0.35) / 1320, k = low ? 0.45 : 1; // draw count, both depths
  rain(ctx, farX, farY, (FAR_N * k) | 0, -slant * 13, 15, 1.1, 'rgba(196,206,245,.34)');
  rain(ctx, nearX, nearY, (NEAR_N * k) | 0, -slant * 30, 30, 1.8, 'rgba(224,234,255,.4)');
  if (!state.settings.lowFps) {
    if (!art[9]) { const [cv, c] = canvas(240, 135, 1); paintVignette(c); art[9] = { cv }; }
    ctx.drawImage(art[9].cv, -PAD, top - PAD, W + PAD * 2, VIEW_H - top + PAD * 2);
  }
}
