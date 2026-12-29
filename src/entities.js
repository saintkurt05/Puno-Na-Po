// Puno Na Po: stranded commuters, `?` boxes, power-ups, recruit streams, bursts and popups.
import { ANCHOR_X, BOX_LIFT, BOX_SIZE, BODY_W, MAX_CROWD, PALETTE, POWERS, STREET_Y } from './config.js';
import { state, emit, on, leaveBehind } from './state.js';
import { drawCommuter, LOOKS, LOOK_COUNT } from './sprites.js';

const FONT = "Impact, Haettenschweiler, 'HelveticaNeue-CondensedBlack', 'Avenir Next Condensed', 'Roboto Condensed', sans-serif-condensed, 'Arial Narrow', Arial, sans-serif";
const INK = PALETTE.ink;

// ---- tuning ----
const TOUCH_X = 28, TOUCH_UP = 68;     // generous: a near miss counts as a pick-up
const BOX_PAD = 8;                     // extra reach around the box
const GONE_X = -45;                    // screen x at which something is behind us for good
const SURGE_GAP = 0.075, SURGE_DELAY = 0.12, BONUS_GAP = 0.06;
const WEIGHTS = { glide: 3, express: 3, surge: 4 };
const TYPES = Object.keys(POWERS);
const MERGE_S = 0.5, POP_LIFE = 0.95, LABEL_LIFE = 1.7;

// ---- pools ----
const make = (n, f) => Array.from({ length: n }, f);
const people = make(64, () => ({ on: false, fresh: false, x: 0, y: 0, look: 0, umb: false, flip: false, phase: 0, wave: 0, next: 0 }));
const boxes = make(6, () => ({ on: false, fresh: false, x: 0, y: 0, phase: 0 }));
const queue = make(64, () => ({ on: false, t: 0, x: 0, y: 0, mode: 0, reason: '' })); // mode 0 = fixed spot, 1 = from behind, 2 = from above
const bits = make(110, () => ({ on: false, x: 0, y: 0, vx: 0, vy: 0, r: 0, spin: 0, t: 0, life: 1, size: 0, color: '', ring: false }));
const pops = make(14, () => ({ on: false, text: '', tone: 'info', x: 0, y: 0, t: 0, life: 1, bump: 0, sum: 0 }));

let clock = 0, lookAt = 0, bitAt = 0, lastType = null, fullAt = -9, inited = false;
let rand = Math.random;
/** Tests can inject a deterministic generator; call without arguments to go back to Math.random. */
export function setEntitiesRand(fn = Math.random) { rand = fn; }

function free(pool) {
  for (let i = 0; i < pool.length; i++) if (!pool[i].on) return pool[i];
  return null;
}
function nextLook() { lookAt = (lookAt + 5) % LOOK_COUNT; return lookAt; } // 5 and 12 share no factor: every look before a repeat

// ---- lifecycle ----
export function initEntities() {
  if (inited) return;
  inited = true;
  on('spawn', onSpawn);
  on('smash', onSmash);
  on('popup', onPopup);
}
export function resetEntities() {
  // A level may lay out its first chunks inside resetLevel(), just before this runs: those spawns belong to the new run.
  for (let i = 0; i < people.length; i++) { const p = people[i]; p.on = p.on && p.fresh; p.fresh = false; }
  for (let i = 0; i < boxes.length; i++) { const b = boxes[i]; b.on = b.on && b.fresh; b.fresh = false; }
  for (let i = 0; i < queue.length; i++) queue[i].on = false;
  for (let i = 0; i < bits.length; i++) bits[i].on = false;
  for (let i = 0; i < pops.length; i++) pops[i].on = false;
  state.power.type = null; state.power.time = 0; state.power.duration = 0;
  clock = 0; lastType = null; fullAt = -9;
  lookAt = Math.floor(rand() * LOOK_COUNT) % LOOK_COUNT;
}

// ---- events in ----
function onSpawn(s) {
  const fresh = state.runTime === 0; // only true between resetRun() and the first tick
  if (s.kind === 'box') {
    const b = free(boxes);
    if (!b) return;
    b.on = true; b.fresh = fresh; b.x = s.x; b.y = s.y; b.phase = rand() * 6;
    return;
  }
  const p = free(people);
  if (!p) return;
  p.on = true; p.fresh = fresh; p.x = s.x; p.y = s.y;
  p.look = nextLook(); p.umb = rand() < 0.6; p.flip = rand() < 0.65;
  p.phase = rand() * 6; p.wave = 0; p.next = 0.3 + rand() * 1.6;
}
function enqueue(t, x, y, mode, reason) {
  const q = free(queue);
  if (!q) return;
  q.on = true; q.t = t; q.x = x; q.y = y; q.mode = mode; q.reason = reason;
}
function onSmash(s) {
  // Queued, not immediate: crowd.js is in the middle of walking its runners when it reports a smash.
  const n = s.bonus | 0;
  for (let i = 0; i < n; i++) enqueue(i * BONUS_GAP, s.x + s.w * (i + 1) / (n + 1), s.y, 0, 'bonus');
}

// ---- recruiting ----
function recruit(x, y, look, reason) {
  const full = state.crowdCount >= MAX_CROWD;
  emit('recruit', { x, y, look, reason });
  let px = x, py = Math.min(y - 74, hordeY() - 88); // above the heads, even mid-jump
  if (reason === 'surge') { px = state.scrollX + ANCHOR_X - 40; py = hordeY() - 92; }
  burst(px, reason === 'surge' ? py + 30 : y - 34, 6, 0);
  if (!full) emit('popup', { text: '+1', tone: 'good', x: px, y: py });
  else if (clock - fullAt > 2.5) { fullAt = clock; emit('popup', { text: 'SIKSIKAN!', tone: 'info', x: px, y: py }); }
}
function hordeY() { return state.runners.length ? Math.min(STREET_Y, state.runners[0].y) : STREET_Y; }

function updateQueue(dt) {
  for (let i = 0; i < queue.length; i++) {
    const q = queue[i];
    if (!q.on) continue;
    q.t -= dt;
    if (q.t > 0) continue;
    q.on = false;
    let x = q.x, y = q.y;
    if (q.mode === 1) { x = state.scrollX - 24; y = hordeY(); }
    else if (q.mode === 2) { x = state.scrollX + 70 + q.x; y = hordeY() - 210; }
    recruit(x, y, nextLook(), q.reason);
  }
}
function updatePeople(dt) {
  const near = state.scrollX + ANCHOR_X + 90, runners = state.runners;
  for (let i = 0; i < people.length; i++) {
    const p = people[i];
    if (!p.on) continue;
    if (p.x - state.scrollX < GONE_X) { p.on = false; leaveBehind(1); continue; }
    if (p.wave > 0) p.wave -= dt;
    else if ((p.next -= dt) <= 0) { p.wave = 0.7; p.next = 1.6 + rand() * 2.6; }
    if (p.x > near) continue;
    for (let k = 0; k < runners.length; k++) {
      const r = runners[k], dy = r.y - p.y;
      if (Math.abs(r.x - p.x) > TOUCH_X || dy < -TOUCH_UP || dy > TOUCH_UP) continue;
      p.on = false;
      recruit(p.x, p.y, p.look, 'stranded');
      break;
    }
  }
}

// ---- boxes and powers ----
function updateBoxes() {
  const near = state.scrollX + ANCHOR_X + 90, runners = state.runners;
  const hx = BOX_SIZE / 2 + BODY_W / 2 + BOX_PAD, hy = BOX_SIZE / 2 + BOX_PAD;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (!b.on) continue;
    if (b.x - state.scrollX < GONE_X) { b.on = false; continue; }
    if (b.x > near) continue;
    const cy = b.y - BOX_LIFT;
    for (let k = 0; k < runners.length; k++) {
      const r = runners[k];
      if (Math.abs(r.x - b.x) > hx || r.y - 56 > cy + hy || r.y < cy - hy) continue;
      b.on = false;
      openBox(b.x, cy);
      break;
    }
  }
}
function pickPower() {
  let total = 0;
  for (let i = 0; i < TYPES.length; i++) total += weight(TYPES[i]);
  let r = rand() * total, pick = null;
  for (let i = 0; i < TYPES.length; i++) {
    const w = weight(TYPES[i]);
    if (!w) continue;
    pick = TYPES[i];
    if ((r -= w) < 0) break;
  }
  return pick;
}
function weight(type) {
  if (type === lastType) return 0;
  if (type === 'surge' && state.crowdCount > MAX_CROWD - POWERS.surge.recruits) return 1; // little room: rarely a surge
  return WEIGHTS[type];
}
function openBox(x, y) {
  const type = pickPower(), def = POWERS[type], pw = state.power;
  lastType = type;
  burst(x, y, 16, 1);
  emit('box', { type });
  if (pw.type) endPower();
  pw.type = type; pw.time = def.duration; pw.duration = def.duration;
  emit('power:start', { type });
  emit('popup', { text: def.label, tone: 'info', x, y: y - 34 });
  if (def.recruits) for (let i = 0; i < def.recruits; i++) enqueue(SURGE_DELAY + i * SURGE_GAP, (i * 53) % 150, 0, i % 3 === 2 ? 2 : 1, 'surge');
  if (!def.duration) endPower();
}
function endPower() {
  const pw = state.power, type = pw.type;
  pw.type = null; pw.time = 0; pw.duration = 0;
  emit('power:end', { type });
}

// ---- bursts ----
const CONFETTI = [PALETTE.good, PALETTE.tactile, PALETTE.white];
const SHARDS = [PALETTE.glow, PALETTE.tactile, PALETTE.line, PALETTE.white];
function bit() { bitAt = (bitAt + 1) % bits.length; return bits[bitAt]; }
function burst(x, y, n, kind) {
  const ring = bit();
  ring.on = true; ring.ring = true; ring.x = x; ring.y = y; ring.vx = ring.vy = 0; ring.t = 0;
  ring.life = kind ? 0.4 : 0.3; ring.size = kind ? 62 : 38; ring.color = kind ? PALETTE.tactile : PALETTE.white;
  const colors = kind ? SHARDS : CONFETTI;
  for (let i = 0; i < n; i++) {
    const b = bit(), a = (i + rand() * 0.7) / n * Math.PI * 2, v = (kind ? 190 : 130) * (0.6 + rand() * 0.7);
    b.on = true; b.ring = false; b.x = x; b.y = y;
    b.vx = Math.cos(a) * v + state.speed * 0.55; b.vy = Math.sin(a) * v - (kind ? 150 : 90);
    b.r = a; b.spin = (rand() - 0.5) * 16; b.t = 0; b.life = (kind ? 0.6 : 0.42) + rand() * 0.18;
    b.size = kind ? 5 + rand() * 6 : 3.5 + rand() * 2.5; b.color = colors[i % colors.length];
  }
}
function updateBits(dt) {
  for (let i = 0; i < bits.length; i++) {
    const b = bits[i];
    if (!b.on) continue;
    b.t += dt;
    if (b.t >= b.life) { b.on = false; continue; }
    b.x += b.vx * dt; b.y += b.vy * dt; b.vy += b.ring ? 0 : 720 * dt; b.r += b.spin * dt;
  }
}

// ---- popups: they live in screen space so the scrolling road does not carry them off before they are read ----
const COUNTER = /^([+-])(\d+)$/;
function onPopup(p) {
  const text = String(p.text), m = COUNTER.exec(text), sign = m ? (m[1] === '+' ? 1 : -1) : 0;
  for (let i = 0; i < pops.length; i++) {
    const q = pops[i];
    if (!q.on) continue;
    if (sign && q.sum * sign > 0 && q.t < MERGE_S) { q.sum += sign * m[2]; q.text = (sign > 0 ? '+' : '') + q.sum; q.t = 0; q.bump = 1; return; }
    if (!sign && q.text === text && q.t < MERGE_S) { q.t = 0; return; }
  }
  let slot = free(pops);
  if (!slot) { slot = pops[0]; for (let i = 1; i < pops.length; i++) if (pops[i].t > slot.t) slot = pops[i]; }
  slot.on = false;
  const x = p.x - state.scrollX;
  let y = Math.max(state.view.top + 92, p.y);
  for (let tries = 0; tries < 3; tries++) {
    let hit = false;
    for (let i = 0; i < pops.length; i++) { const q = pops[i]; if (q.on && Math.abs(q.x - x) < 120 && Math.abs(q.y - rise(q) - y) < 32) hit = true; }
    if (!hit) break;
    y += y - 34 > state.view.top + 70 ? -34 : 34;
  }
  slot.on = true; slot.text = text; slot.tone = p.tone in TONES ? p.tone : 'info'; slot.x = x; slot.y = y;
  slot.t = 0; slot.bump = 1; slot.sum = sign ? sign * m[2] : 0;
  slot.life = text.length > 10 ? LABEL_LIFE : sign ? POP_LIFE : 1.2;
}
function rise(p) { return 34 * (1 - (1 - p.t / p.life) * (1 - p.t / p.life)); }
function updatePops(dt) {
  for (let i = 0; i < pops.length; i++) {
    const p = pops[i];
    if (!p.on) continue;
    p.t += dt; p.x -= state.speed * 0.12 * dt; p.bump = Math.max(0, p.bump - dt * 6);
    if (p.t >= p.life) p.on = false;
  }
}

export function updateEntities(dt) {
  clock += dt;
  const pw = state.power;
  if (pw.type) { pw.time -= dt; if (pw.time <= 0) endPower(); }
  updateQueue(dt);
  updatePeople(dt);
  updateBoxes();
  updateBits(dt);
  updatePops(dt);
}

// ---- drawing ----
let boxArt = null, artRes = 0;
const textArt = new Map();
const TONES = { good: PALETTE.good, bad: PALETTE.danger, info: PALETTE.tactile };
function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.ceil(w * artRes); c.height = Math.ceil(h * artRes);
  const g = c.getContext('2d');
  g.scale(artRes, artRes); g.lineJoin = 'round'; g.lineCap = 'round';
  return c;
}
function checkRes() {
  const r = Math.min(2.5, Math.max(1, Math.ceil(state.view.scale * state.view.dpr * 4) / 4));
  if (r !== artRes) { artRes = r; boxArt = null; textArt.clear(); }
}
const BOX_ART = 96;
function paintBox() {
  boxArt = canvas(BOX_ART, BOX_ART);
  const g = boxArt.getContext('2d'), c = BOX_ART / 2, s = BOX_SIZE, h = s / 2;
  const halo = g.createRadialGradient(c, c, 14, c, c, 47);
  halo.addColorStop(0, 'rgba(255,207,46,.6)'); halo.addColorStop(1, 'rgba(255,181,69,0)');
  g.fillStyle = halo; g.fillRect(0, 0, BOX_ART, BOX_ART);
  g.beginPath(); g.roundRect(c - h, c - h, s, s, 8); g.fillStyle = '#d97f1c'; g.fill();
  g.save(); g.clip();
  g.fillStyle = PALETTE.glow; g.beginPath(); g.roundRect(c - h, c - h, s, s - 5, 8); g.fill();
  g.fillStyle = '#ffd98a'; g.fillRect(c - h, c - h, s, 5);
  g.restore();
  g.beginPath(); g.roundRect(c - h, c - h, s, s, 8); g.lineWidth = 3; g.strokeStyle = INK; g.stroke();
  g.fillStyle = '#d97f1c';
  for (let i = 0; i < 4; i++) { g.beginPath(); g.arc(c + (i & 1 ? 13.5 : -13.5), c + (i & 2 ? 10.5 : -11), 1.8, 0, 7); g.fill(); }
  g.font = `36px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  g.lineWidth = 3.4; g.strokeStyle = PALETTE.white; g.strokeText('?', c, c + 12);
  g.fillStyle = PALETTE.line; g.fillText('?', c, c + 12);
}
function textSprite(text, tone) {
  const key = tone + text;
  let s = textArt.get(key);
  if (s) return s;
  if (textArt.size > 70) textArt.clear();
  const size = COUNTER.test(text) ? 38 : 31, font = `${size}px ${FONT}`;
  const probe = canvas(1, 1).getContext('2d');
  probe.font = font;
  const w = Math.ceil(probe.measureText(text).width) + 20, h = size + 18;
  const cv = canvas(w, h), g = cv.getContext('2d');
  g.font = font; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  g.lineWidth = 8; g.strokeStyle = INK; g.strokeText(text, w / 2, size + 4);
  g.fillStyle = tone === 'bad' ? '#ff7a6b' : TONES[tone]; g.fillText(text, w / 2, size + 4);
  s = { cv, w, h };
  textArt.set(key, s);
  return s;
}

function drawPerson(ctx, p, x) {
  const waving = p.wave > 0, hop = waving ? Math.abs(Math.sin(p.wave / 0.7 * Math.PI * 2)) * 9 : 0;
  const breathe = Math.sin(clock * 3.2 + p.phase);
  ctx.globalAlpha = 0.3; ctx.fillStyle = INK;
  ctx.beginPath(); ctx.ellipse(x, p.y + 1, 15 - hop * 0.4, 3.6, 0, 0, 7); ctx.fill();
  ctx.globalAlpha = 1;
  ctx.save();
  ctx.translate(x, p.y - hop);
  if (p.flip) ctx.scale(-1, 1);
  if (p.umb) ctx.rotate(waving ? Math.sin(p.wave * 18) * 0.07 : breathe * 0.012);
  ctx.scale(1, 1 + breathe * 0.012);
  drawCommuter(ctx, p.look, p.umb ? 'wait' : 'stand', 0, 0, 0, 1);
  if (waving) { // free hand up, over the resting far arm
    const a = Math.sin(p.wave * 22) * 5, L = LOOKS[p.look];
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-5, -36); ctx.lineTo(-14, -41); ctx.lineTo(-17 + a, -55);
    ctx.lineWidth = 8.6; ctx.strokeStyle = INK; ctx.stroke();
    ctx.lineWidth = 4.6; ctx.strokeStyle = L.skin; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-5, -36); ctx.lineTo(-11, -39.5); ctx.lineWidth = 6; ctx.strokeStyle = L.top; ctx.stroke();
  }
  ctx.restore();
}
export function drawEntities(ctx) {
  checkRes();
  const w = state.view.w, sx = state.scrollX;
  for (let i = 0; i < people.length; i++) {
    const p = people[i];
    if (!p.on) continue;
    const x = p.x - sx;
    if (x > -50 && x < w + 50) drawPerson(ctx, p, x);
  }
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (!b.on) continue;
    const x = b.x - sx;
    if (x < -60 || x > w + 60) continue;
    if (!boxArt) paintBox();
    const k = 1 + Math.sin(clock * 5 + b.phase) * 0.03;
    ctx.save();
    ctx.translate(x, b.y - BOX_LIFT + Math.sin(clock * 3 + b.phase) * 5);
    ctx.rotate(Math.sin(clock * 2.1 + b.phase) * 0.07);
    ctx.scale(k, k);
    ctx.drawImage(boxArt, -BOX_ART / 2, -BOX_ART / 2, BOX_ART, BOX_ART);
    ctx.restore();
  }
}
export function drawPopups(ctx) {
  checkRes();
  const calm = state.settings.reducedMotion;
  ctx.save();
  ctx.lineWidth = 1.6;
  for (let i = 0; i < bits.length; i++) {
    const b = bits[i];
    if (!b.on) continue;
    const k = b.t / b.life, x = b.x - state.scrollX;
    if (b.ring) {
      const e = 1 - (1 - k) * (1 - k);
      ctx.globalAlpha = 1 - k; ctx.strokeStyle = b.color; ctx.lineWidth = 7 * (1 - k) + 0.5;
      ctx.beginPath(); ctx.arc(x, b.y, 10 + b.size * e, 0, 7); ctx.stroke();
      ctx.lineWidth = 1.6;
    } else {
      const s = b.size * (1 - k * k * 0.7), c = Math.cos(b.r) * s, n = Math.sin(b.r) * s;
      ctx.globalAlpha = k < 0.6 ? 1 : (1 - k) / 0.4; ctx.fillStyle = b.color; ctx.strokeStyle = INK;
      ctx.beginPath(); ctx.moveTo(x + c, b.y + n); ctx.lineTo(x - n * 0.7, b.y + c * 0.7); ctx.lineTo(x - c, b.y - n); ctx.lineTo(x + n * 0.7, b.y - c * 0.7); ctx.closePath();
      ctx.fill(); ctx.stroke();
    }
  }
  for (let i = 0; i < pops.length; i++) {
    const p = pops[i];
    if (!p.on) continue;
    const s = textSprite(p.text, p.tone), k = p.t / p.life;
    const z = calm ? 1 : 1 + p.bump * 0.32, w = s.w * z, h = s.h * z;
    const x = Math.min(state.view.w - s.w / 2 - 8, Math.max(s.w / 2 + 8, p.x));
    ctx.globalAlpha = k < 0.7 ? 1 : (1 - k) / 0.3;
    ctx.drawImage(s.cv, x - w / 2, p.y - rise(p) - h / 2, w, h);
  }
  ctx.restore();
}
