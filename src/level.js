// MRT-2 Rush: endless level. Chunk builder (pure), pooled runtime, and drawing of platforms, obstacles and badges.
import {
  MODE, TIER_Y, STREET_Y, VIEW_H, ANCHOR_X, STATIONS, OBSTACLES, PALETTE as C, STATION_SECONDS, maxGap, speedAt,
} from './config.js';
import { state, emit, on } from './state.js';
import { drawCommuter } from './sprites.js';

// ---------------------------------------------------------------------------------------------------------------
// 1. Chunk builder. A chunk is one main route (always survivable alone) plus optional upper routes.
//    All spacing is in seconds of running, all gaps in seconds of flight and capped by maxGap(), so one recipe is fair at every speed.
// ---------------------------------------------------------------------------------------------------------------
const LEAD = 0.58, TAIL = 0.58; // clear ground at each end; two of them make a legal join (1.16 s)
const OVERLAP = 0.45;           // seconds that two tiers overlap at a climb or a drop
const KIND = ['street', 'mrt', 'footbridge'];

class Builder {
  constructor(speed, rand, enter) {
    this.s = speed; this.rand = rand; this.tier = enter; this.x = 0;
    this.d = Math.min(1, Math.max(0, (speed - 300) / 260));
    this.platforms = []; this.obstacles = []; this.spawns = []; this.gaps = [];
    this.flood = false; this.cur = null; this.runX = 0; this.runW = 0;
    this.open(0);
  }
  px(sec) { return Math.round(sec * this.s); }
  /** Breathing room between challenges: tightens as the run speeds up, never under the contract minimum. */
  rest(extra = 0) { return 1.14 + extra + this.rand() * (0.5 - 0.3 * this.d); }
  open(x) {
    this.cur = { x, w: 0, y: TIER_Y[this.tier], tier: this.tier, kind: KIND[this.tier], flooded: this.tier === 0 && this.flood, seed: (this.rand() * 1e6) | 0 };
    this.platforms.push(this.cur);
  }
  grow(w) { this.x += w; this.cur.w = this.x - this.cur.x; }
  /** Run for `sec` seconds, with `n` stranded commuters waiting along it. */
  run(sec, n = 0, pos = 0.5) {
    if (sec > 1.2) sec = 1.2 + (sec - 1.2) * (1 - 0.6 * this.d); // slack melts away with speed, the fair minimum stays
    this.runX = this.x; this.runW = this.px(sec); this.grow(this.runW);
    if (n) this.recruits(n, this.runX, this.runW, this.tier, pos);
    return this;
  }
  recruits(n, x, w, tier, pos = 0.5) {
    const step = Math.min(Math.max(36, this.s * 0.125), (w - 84) / Math.max(1, n - 1));
    const span = step * (n - 1), start = x + 42 + (w - 84 - span) * pos;
    for (let i = 0; i < n; i++) this.spawns.push({ kind: 'recruit', x: Math.round(start + i * step), y: TIER_Y[tier], tier });
  }
  box(pos = 0.5) { this.spawns.push({ kind: 'box', x: Math.round(this.runX + this.runW * pos), y: TIER_Y[this.tier], tier: this.tier }); return this; }
  put(type) {
    const d = OBSTACLES[type];
    this.obstacles.push({ type, kind: d.kind, x: this.x, w: d.w, y: TIER_Y[this.tier], h: d.h, need: d.need || 0, loss: d.loss || 0, bonus: d.bonus || 0, cap: d.cap || 0, variant: (this.rand() * 3) | 0, tier: this.tier });
    this.grow(d.w);
    return this;
  }
  /**
   * Mind the gap. Two honest widths: `short` is cleared by the whole horde with a tap, `long` is too wide for anybody's tap,
   * so it asks for a hold. The band between them, where a tap saves the front and drops the tail, is never used.
   */
  gap(toTier = this.tier, long = false) {
    const rise = TIER_Y[this.tier] - TIER_Y[toTier], r = this.rand();
    const sec = rise > 0 ? 0.24 + 0.008 * r + 0.02 * this.d : rise < 0 ? 0.31 + 0.07 * r : long ? 0.417 + 0.004 * r : 0.23 + 0.055 * r + 0.04 * this.d;
    const w = Math.round(Math.min(this.s * sec, maxGap(this.s, rise) * 0.95));
    this.gaps.push({ x: this.x, w });
    this.x += w; this.tier = toTier; this.open(this.x);
    return this;
  }
  /** Next tier starts above (or below) the end of this one, so no pit has to be crossed. */
  shift(toTier) {
    const o = this.px(OVERLAP);
    this.cur.mark = toTier > this.tier ? 1 : 0;
    this.tier = toTier; this.x -= o; this.open(this.x);
    return this;
  }
  water(on) { this.flood = on; if (this.cur.w === 0) this.cur.flooded = on && this.tier === 0; else { this.open(this.x); } return this; }
  /** Optional upper route above the main one. */
  upper(tier, x0, x1, n, pos = 0.5, box = false) {
    x0 = Math.round(x0); x1 = Math.round(x1);
    this.platforms.push({ x: x0, w: x1 - x0, y: TIER_Y[tier], tier, kind: KIND[tier], flooded: false, seed: (this.rand() * 1e6) | 0, optional: true });
    const from = this.spawns.length;
    if (n) this.recruits(n, x0, x1 - x0, tier, pos);
    for (let i = from; i < this.spawns.length; i++) this.spawns[i].reward = true;
    if (box) this.spawns.push({ kind: 'box', x: Math.round((x0 + x1) / 2), y: TIER_Y[tier], tier });
    return this;
  }
  done() {
    const byX = (a, b) => a.x - b.x;
    return {
      length: this.x, platforms: this.platforms.filter((p) => p.w > 0).sort(byX),
      obstacles: this.obstacles.sort(byX), spawns: this.spawns.sort(byX), gaps: this.gaps,
    };
  }
}

// enter/exit: tier of the main route at each end. from: earliest run time in seconds. weight: how often.
const def = (id, enter, exit, from, weight, build) => ({ id, enter, exit, from, weight, build });
export const CHUNKS = Object.freeze([
  // ---- street to street ----
  def('kanto-barrier', 0, 0, 0, 3, (b) => b.run(LEAD + 0.75, 3).put('barrier').run(b.rest(0.3), 2).run(TAIL)),
  def('turnstile-row', 0, 0, 0, 3, (b) => b.run(LEAD + 0.9, 3).put('turnstile').run(b.rest(0.2), 2).run(TAIL + 0.2).box(0.2)),
  def('baha-manhole', 0, 0, 0, 3, (b) => b.run(LEAD).water(true).run(0.95, 2).put('manhole').run(b.rest(0.2), 2).water(false).run(TAIL)),
  def('tricycle-pila', 0, 0, 0, 3, (b) => b.run(LEAD + 0.6, 2).put('tricycle').run(b.rest(0.4), 3).box(0.62).put('barrier').run(1.1)),
  def('mind-the-gap', 0, 0, 8, 3, (b) => b.run(LEAD + 0.6, 2).gap().run(b.rest(0.35), 3).box(0.5).gap().run(1.25, 1).run(TAIL)),
  def('overpass-choice', 0, 0, 6, 3, (b) => {
    b.run(LEAD + 0.6, 1);
    const x0 = b.x;
    b.run(0.8).put('barrier').run(b.rest(0.45), 1).put('manhole').run(1.0);
    b.upper(1, x0, b.x, 5, 0.6, true);
    b.run(1.35, 1).run(TAIL);
  }),
  def('two-tier-bridge', 0, 0, 14, 3, (b) => {
    b.run(LEAD + 0.5, 1);
    const x0 = b.x;
    b.run(1.0).put('cable').run(b.rest(0.75), 1).run(0.25).put('tricycle').run(1.4, 1).run(0.9);
    b.upper(1, x0, x0 + b.px(1.6), 2, 0.4);
    b.upper(2, x0 + b.px(1.35), b.x - b.px(0.2), 5, 0.7, true);
    b.run(1.5).run(TAIL);
  }),
  def('live-wires', 0, 0, 18, 2, (b) => b.run(LEAD + 0.45, 2).put('cable').run(b.rest(0.15), 2).put('cable').run(b.rest(0.3), 2).put('barrier').run(1.1)),
  def('baha-islands', 0, 0, 30, 3, (b) => b.run(LEAD).water(true).run(0.7, 2).gap().run(b.rest(0.1), 2).gap(0, b.d > 0.5).run(b.rest(0.1), 2).gap().run(1.25, 1).water(false).run(TAIL)),
  def('station-stop', 0, 0, 20, 4, (b) => b.run(LEAD + 0.7, 2, 0.3).shift(1).run(1.7, 3, 0.8).put('traindoor').run(1.4, 2, 0.6).shift(0).run(1.6, 1, 0.9).run(TAIL)),
  def('jeepney-jam', 0, 0, 45, 4, (b) => {
    b.run(LEAD + 0.9, 3);
    const x0 = b.x - b.px(0.5);
    b.put('jeepney').run(1.45, 2);
    b.upper(1, x0, b.x, 4, 0.8);
    b.run(1.3).run(TAIL);
  }),
  def('bus-bay', 0, 0, 45, 4, (b) => b.run(LEAD + 1.0, 4).box(0.8).put('bus').run(1.7, 3).put('manhole').run(1.15)),
  def('trapik', 0, 0, 62, 3, (b) => b.run(LEAD + 0.6, 2).put('tricycle').run(b.rest(0.25), 2).put('jeepney').run(b.rest(0.45), 2).run(TAIL)),
  def('gulo-sa-kanto', 0, 0, 75, 4, (b) => b.run(LEAD + 0.58, 2).put('tricycle').run(b.rest()).gap().run(b.rest(0.05), 1).put('jeepney').run(b.rest(), 1).run(TAIL)),
  def('baha-at-kuryente', 0, 0, 80, 4, (b) => b.run(LEAD).water(true).run(0.6, 1).put('cable').run(b.rest()).gap().run(b.rest(0.05), 1).put('manhole').run(b.rest()).gap().run(1.2, 1).water(false).run(TAIL)),
  // ---- street up to the station ----
  def('akyat', 0, 1, 8, 3, (b) => b.run(LEAD + 1.1, 2, 0.2).shift(1).run(1.75, 3, 0.8).box(0.65).run(TAIL)),
  def('akyat-gap', 0, 1, 16, 3, (b) => b.run(LEAD + 0.5, 2).put('manhole').run(1.35, 1, 0.3).gap(1).run(1.4, 2, 0.7).run(TAIL)),
  // ---- along the elevated platform ----
  def('platform-hops', 1, 1, 0, 3, (b) => b.run(LEAD + 0.55, 2).gap().run(b.rest(0.2), 2).gap().run(b.rest(0.1), 2).box(0.5).gap().run(1.2, 1).run(TAIL)),
  def('fare-gates', 1, 1, 0, 2, (b) => b.run(LEAD + 0.8, 3).put('turnstile').run(b.rest(0.25), 2).gap().run(1.15, 1).run(TAIL)),
  def('train-door', 1, 1, 20, 5, (b) => b.run(LEAD + 1.15, 4, 0.4).put('traindoor').run(1.6, 3, 0.7).box(0.6).run(TAIL)),
  def('footbridge-over', 1, 1, 10, 3, (b) => {
    b.run(LEAD + 0.55, 1);
    const x0 = b.x;
    b.run(0.95).put('barrier').run(b.rest(0.4), 1).put('cable').run(1.0);
    b.upper(2, x0, b.x, 5, 0.6, true);
    b.run(1.3).run(TAIL);
  }),
  def('hagdan', 1, 1, 26, 3, (b) => b.run(LEAD + 0.9, 2, 0.2).shift(2).run(1.8, 3, 0.8).gap().run(b.rest(0.1), 2).gap(1).run(1.35, 1, 0.8).run(TAIL)),
  def('siksikan', 1, 1, 50, 4, (b) => b.run(LEAD + 0.9, 3).put('traindoor').run(b.rest(0.4), 3).gap().run(1.35, 2, 0.6).put('traindoor').run(1.25, 1)),
  def('last-trip', 1, 1, 85, 4, (b) => b.run(LEAD + 0.58, 1).put('barrier').run(b.rest()).gap().run(b.rest(0.1), 2).put('traindoor').run(b.rest()).gap().run(1.2, 1).run(TAIL)),
  // ---- back down to the street ----
  def('baba', 1, 0, 0, 3, (b) => b.run(LEAD + 0.6, 2).shift(0).run(1.8, 2, 0.85).put('barrier').run(1.1)),
  def('baba-gap', 1, 0, 12, 3, (b) => b.run(LEAD + 0.7, 2).gap(0).run(1.6, 3, 0.85).box(0.7).run(TAIL)),
]);
const BY_ID = new Map(CHUNKS.map((c) => [c.id, c]));

/** Pure. x values are relative to the chunk's left edge. */
export function buildChunk(id, speed, rand = Math.random) {
  const c = BY_ID.get(id);
  if (!c) throw new Error('unknown chunk ' + id);
  const b = new Builder(speed, rand, c.enter);
  c.build(b);
  const out = b.done();
  out.id = id; out.enter = c.enter; out.exit = c.exit;
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// 2. Runtime
// ---------------------------------------------------------------------------------------------------------------
const START_X = -700, INTRO_END = 1300;
const AHEAD = 900, BEHIND = 320, BOX_EVERY = 15.5, BIG_NEED = [160, 28, 110, 20, 70, 16, 0, 12], DOOR_NEED = [140, 18, 80, 12, 0, 8];
const platPool = [], obsPool = [], spawnPool = [], gapPool = [];
const spawnQ = [], gaps = [];
const payload = { kind: '', x: 0, y: 0 };
let genX = 0, tier = 0, introSent = false, boxT = -99, doorAge = 0, bigAge = 0, upstairs = 0, offer = 0, bigSeen = false;
let last1 = '', last2 = '', last3 = '';
let rng = Math.random, seed = 0;

/** Tests and the visual harness: a fixed seed gives the same endless level. 0 = random. */
export function seedLevel(n) { seed = n; }
export function mulberry(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function dropAt(arr, i, pool) {
  pool.push(arr[i]);
  for (let j = i + 1; j < arr.length; j++) arr[j - 1] = arr[j];
  arr.length--;
}
function addPlatform(x, w, t, kind, flooded, sd, mark) {
  const list = state.platforms;
  for (let i = list.length - 1; i >= 0; i--) { // continue the same surface instead of making a seam
    const q = list[i];
    if (q.tier === t && q.kind === kind && q.flooded === flooded && q.x + q.w === x) { q.w += w; q.mark = mark || 0; return; }
  }
  const p = platPool.pop() || {};
  p.x = x; p.w = w; p.y = TIER_Y[t]; p.tier = t; p.kind = kind; p.flooded = flooded; p.seed = sd; p.mark = mark || 0;
  list.push(p);
  for (let i = list.length - 1; i > 0 && list[i - 1].x > list[i].x; i--) { const s = list[i]; list[i] = list[i - 1]; list[i - 1] = s; }
}
function addObstacle(d, x) {
  const o = obsPool.pop() || {};
  o.type = d.type; o.kind = d.kind; o.x = x; o.w = d.w; o.y = d.y; o.h = d.h; o.need = d.need; o.loss = d.loss; o.bonus = d.bonus; o.cap = d.cap;
  o.cleared = false; o.clearT = 0; o.clearDir = 1; o.variant = d.variant; o.shoved = false; o.near = false; o.pop = 0; o.hits = 0;
  state.obstacles.push(o);
}
function queueSpawn(kind, x, y) {
  const s = spawnPool.pop() || {};
  s.kind = kind; s.x = x; s.y = y;
  spawnQ.push(s);
}
const DOOR = new Set(['train-door', 'siksikan', 'station-stop', 'last-trip']);
const BIG = new Set(['jeepney-jam', 'bus-bay', 'trapik', 'gulo-sa-kanto']);
function weightOf(c, t) {
  if (c.enter !== tier || c.from > t || c.id === last1) return 0;
  if (!bigSeen && t > 37) { // the first 12+ block arrives before a minute is up
    if (t >= 45 && tier === 0) return BIG.has(c.id) ? c.weight : 0;
    if (tier === 0 ? c.exit === 1 : c.exit === 1 && upstairs > 0) return 0;
  }
  let w = c.weight;
  if (c.id === last2) w *= 0.15; else if (c.id === last3) w *= 0.4;
  if (tier === 1) { if (upstairs >= 4) return c.exit === 0 ? w : 0; if (c.exit === 0) w *= upstairs < 1 ? 0.15 : upstairs; }
  if (t > 20 && doorAge > 2) { if (DOOR.has(c.id)) w *= 9; else if (tier === 0 && c.exit === 1) w *= 2.5; }
  if (t > 45) { if (BIG.has(c.id)) w *= bigAge > 2 ? 6 : 1.3; else if (bigAge > 3 && tier === 1 && c.exit === 0) w *= 6; else if (bigAge > 3 && c.exit === 1) w *= 0.2; }
  if (t > 70 && c.from < 5) w *= 0.6;
  return w;
}
function pickChunk(t) {
  let sum = 0;
  for (let i = 0; i < CHUNKS.length; i++) sum += weightOf(CHUNKS[i], t);
  let r = rng() * sum, pick = null;
  for (let i = 0; i < CHUNKS.length; i++) { const w = weightOf(CHUNKS[i], t); if (w > 0) { pick = CHUNKS[i]; r -= w; if (r < 0) break; } }
  return pick;
}
const histX = new Float64Array(16), histId = new Array(16).fill('');
let histN = 0;
/** Balance tools: which chunk is at world x. */
export function chunkAt(x) { for (let i = histN - 1; i >= 0 && i > histN - 17; i--) if (histX[i % 16] <= x) return histId[i % 16]; return ''; }
/**
 * Crowd economy. supply = recruits offered per second: [until t, rate, from t, rate], eased in between.
 * After 45 s only 8+ and bigger blocks give a bonus. From 30 s a hazard can take more people (up to 12).
 */
export const ECONOMY = Object.freeze({ supply: [20, 0.44, 45, 0.08], capEvery: 5, bonusUntil: 45 });
const supplyAt = (t) => { const q = ECONOMY.supply; return q[1] + (q[3] - q[1]) * Math.min(1, Math.max(0, (t - q[0]) / (q[2] - q[0]))); };
/** People needed for a block that is reached at time t. Badges grow with the horde; the small ones stay at 4. */
export function needAt(type, t) {
  const base = OBSTACLES[type].need || 0, steps = base === 12 ? BIG_NEED : base === 8 ? DOOR_NEED : null;
  if (!steps) return base;
  for (let i = 0; i < steps.length; i += 2) if (t >= steps[i]) return steps[i + 1];
  return base;
}
function appendChunk() {
  const s = speedAt(state.runTime);
  const t = state.runTime + Math.max(0, genX - state.scrollX - ANCHOR_X) / s;
  const c = pickChunk(t), k = buildChunk(c.id, s, rng);
  for (let i = 0; i < k.platforms.length; i++) { const p = k.platforms[i]; addPlatform(genX + p.x, p.w, p.tier, p.kind, p.flooded, p.seed, p.mark); }
  for (let i = 0; i < k.obstacles.length; i++) {
    const o = k.obstacles[i], need = needAt(o.type, t + o.x / s);
    if (need > o.need) { o.need = need; o.loss = Math.round(need / 3); }
    if (ECONOMY.capEvery && o.kind === 'hazard') o.cap = Math.min(12, Math.round(o.cap * (1 + Math.max(0, t - 30) / ECONOMY.capEvery)));
    if (t > ECONOMY.bonusUntil) o.bonus = o.need >= 8 ? 1 : 0; // late on, only the big pushes pay
    addObstacle(o, genX + o.x);
  }
  for (let i = 0; i < k.gaps.length; i++) { const g = gapPool.pop() || {}; g.x = genX + k.gaps[i].x; g.w = k.gaps[i].w; gaps.push(g); }
  // Crowd economy: rewards on the upper routes are always there, the main route gets what is left of the budget.
  offer = Math.min(6, offer + (k.length / s) * supplyAt(t));
  for (let i = 0; i < k.spawns.length; i++) if (k.spawns[i].reward) offer--;
  for (let i = 0; i < k.spawns.length; i++) {
    const q = k.spawns[i];
    if (q.kind === 'recruit' && !q.reward) { if (offer < 0.5) continue; offer--; }
    if (q.kind === 'box') { const at = t + q.x / s; if (at - boxT < BOX_EVERY) continue; boxT = at; }
    queueSpawn(q.kind, genX + q.x, q.y);
  }
  histX[histN % 16] = genX; histId[histN++ % 16] = c.id;
  doorAge = DOOR.has(c.id) ? 0 : doorAge + 1;
  if (BIG.has(c.id)) { bigAge = 0; bigSeen = true; } else bigAge++;
  upstairs = c.exit === 1 ? (tier === 1 ? upstairs + 1 : 0) : 0;
  tier = c.exit; genX += k.length;
  last3 = last2; last2 = last1; last1 = c.id;
}

function markShoved(p) { // an `impact` is a block that was not strong-armed: it gets shoved aside, not flipped
  for (let i = 0; i < state.obstacles.length; i++) {
    const o = state.obstacles[i];
    if (o.type === p.type && o.clearT < 0.05 && !o.shoved && p.x > o.x - 90 && p.x < o.x + o.w + 90) { o.shoved = true; return; }
  }
}
const surface = { paint: null }; // world.js may hang its light on the ground here (see 'level:surface')
export function initLevel() {
  emit('level:surface', surface);
  on('impact', markShoved);
  on('view', dropArt);
}
export function resetLevel() {
  while (state.platforms.length) platPool.push(state.platforms.pop());
  while (state.obstacles.length) obsPool.push(state.obstacles.pop());
  while (spawnQ.length) spawnPool.push(spawnQ.pop());
  while (gaps.length) gapPool.push(gaps.pop());
  rng = seed ? mulberry(seed) : Math.random;
  histN = 0;
  genX = INTRO_END; tier = 0; introSent = false; boxT = -4; doorAge = 0; bigAge = 0; bigSeen = false; offer = -1; upstairs = 0; last1 = last2 = last3 = '';
  addPlatform(START_X, INTRO_END - START_X, 0, 'street', false, 1, 0);
  signSlot.fill(-1);
}
export function updateLevel(dt) {
  const left = state.scrollX, right = left + state.view.w;
  if (state.mode === MODE.PLAYING) {
    if (!introSent) { introSent = true; queueSpawn('recruit', 640, STREET_Y); queueSpawn('recruit', 860, STREET_Y); queueSpawn('recruit', 1070, STREET_Y); }
    while (genX < right + AHEAD) appendChunk();
  } else while (genX < right + AHEAD) { addPlatform(genX, 960, 0, 'street', false, 1, 0); genX += 960; }

  while (spawnQ.length && spawnQ[0].x < right + 220) {
    payload.kind = spawnQ[0].kind; payload.x = spawnQ[0].x; payload.y = spawnQ[0].y;
    dropAt(spawnQ, 0, spawnPool);
    emit('spawn', payload);
  }
  const front = left + ANCHOR_X, obs = state.obstacles;
  for (let i = obs.length - 1; i >= 0; i--) {
    const o = obs[i];
    if (o.cleared) o.clearT += dt;
    else {
      if (o.type === 'traindoor' && !o.near && o.x - front < 700) { o.near = true; emit('traindoor:near'); }
      if (o.need && state.crowdCount >= o.need) o.pop = Math.min(1, o.pop + dt * 5); else o.pop = 0;
    }
    if (o.x + o.w < left - BEHIND || (o.cleared && o.clearT > 1.8)) dropAt(obs, i, obsPool);
  }
  const ps = state.platforms;
  for (let i = ps.length - 1; i >= 0; i--) if (ps[i].x + ps[i].w < left - BEHIND) dropAt(ps, i, platPool);
  for (let i = gaps.length - 1; i >= 0; i--) if (gaps[i].x + gaps[i].w < left - BEHIND) dropAt(gaps, i, gapPool);
}

// ---------------------------------------------------------------------------------------------------------------
// 3. Art. Everything below is painted once into small canvases at device resolution, then blitted.
// ---------------------------------------------------------------------------------------------------------------
const INK = C.ink;
const FONT = "Impact, Haettenschweiler, 'HelveticaNeue-CondensedBlack', 'Avenir Next Condensed', 'Roboto Condensed', sans-serif-condensed, 'Arial Narrow', Arial, sans-serif";
let res = 0;
const art = []; // slot -> { cv, w, h, ox, oy }
function dropArt() {
  const r = Math.min(2.5, Math.max(0.75, state.view.scale * state.view.dpr));
  if (Math.abs(r - res) > 0.01) { res = r; art.length = 0; }
}
function make(slot, w, h, ox, oy, paint, a, b) {
  if (!res) dropArt();
  const cv = document.createElement('canvas');
  cv.width = Math.ceil(w * res); cv.height = Math.ceil(h * res);
  const c = cv.getContext('2d');
  c.scale(res, res); c.translate(ox, oy); c.lineJoin = 'round'; c.lineCap = 'round';
  paint(c, a, b);
  return (art[slot] = { cv, w: cv.width / res, h: cv.height / res, ox, oy });
}
const blit = (ctx, s, x, y) => ctx.drawImage(s.cv, x - s.ox, y - s.oy, s.w, s.h);

function ink(c, fill, lw = 2.2) { if (fill) { c.fillStyle = fill; c.fill(); } c.lineWidth = lw; c.strokeStyle = INK; c.stroke(); }
function rr(c, x, y, w, h, r, fill, lw) { c.beginPath(); c.roundRect(x, y, w, h, r); if (lw === 0) { c.fillStyle = fill; c.fill(); } else ink(c, fill, lw); }
function rect(c, x, y, w, h, fill) { c.fillStyle = fill; c.fillRect(x, y, w, h); }
function line(c, x0, y0, x1, y1, w, color) { c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.lineWidth = w; c.strokeStyle = color; c.stroke(); }
function disc(c, x, y, r, fill, lw) { c.beginPath(); c.arc(x, y, r, 0, 7); if (lw === 0) { c.fillStyle = fill; c.fill(); } else ink(c, fill, lw); }
function poly(c, pts, fill, lw) { c.beginPath(); for (let i = 0; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]); c.closePath(); if (lw === 0) { c.fillStyle = fill; c.fill(); } else ink(c, fill, lw); }
function text(c, s, x, y, size, color, maxW) { c.font = `${size}px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = color; c.fillText(s, x, y, maxW); }
function stripes(c, x, y, w, h, a, b, step = 10) {
  c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip();
  rect(c, x, y, w, h, a); c.fillStyle = b;
  for (let i = -h; i < w + h; i += step * 2) { c.beginPath(); c.moveTo(x + i, y + h); c.lineTo(x + i + step, y + h); c.lineTo(x + i + step + h, y); c.lineTo(x + i + h, y); c.fill(); }
  c.restore();
}
function wheel(c, x, y, r) { disc(c, x, y, r, '#2a2540'); disc(c, x, y, r * 0.52, '#c9c6da', 1.6); disc(c, x, y, r * 0.16, INK, 0); }
/** Passengers squeezed into a window: real commuter heads, clipped. */
function passengers(c, x, y, w, h, n, scale, first) {
  c.save(); c.beginPath(); c.roundRect(x, y, w, h, 3); c.clip();
  rect(c, x, y, w, h, '#4b3a55'); rect(c, x, y, w, h * 0.45, '#8a6a4c');
  for (let i = 0; i < n; i++) drawCommuter(c, first + i * 5, 'stand', 0, x + (w * (i + 0.5)) / n - 2, y + h + 34 * scale + (i % 2) * 4, scale);
  c.fillStyle = 'rgba(190,220,255,.16)'; c.beginPath(); c.moveTo(x + w * 0.2, y); c.lineTo(x + w * 0.45, y); c.lineTo(x + w * 0.2, y + h); c.lineTo(x - w * 0.05, y + h); c.fill();
  c.restore();
  c.beginPath(); c.roundRect(x, y, w, h, 3); ink(c, null, 1.8);
}

// ---- obstacle painters: origin = bottom-left of the hit box, y up is negative ----
function paintTurnstile(c) {
  rr(c, -2, -6, 68, 7, 2, '#6b6788');
  for (let i = 0; i < 3; i++) {
    const x = i * 22.5;
    rr(c, x, -46, 19, 42, 4, '#d5d8e8'); rect(c, x + 2.5, -26, 14, 5, C.line); rect(c, x + 13, -43, 4, 36, 'rgba(26,22,48,.14)');
    rr(c, x + 1, -57, 17, 14, 4, '#3a3560'); disc(c, x + 9.5, -50, 4.4, C.danger, 0);
    line(c, x + 7.6, -52, x + 11.4, -48, 1.5, '#fff'); line(c, x + 11.4, -52, x + 7.6, -48, 1.5, '#fff');
    disc(c, x + 9.5, -33, 4.4, '#9a98b4', 1.8);
    line(c, x + 9.5, -33, x + 22, -33, 6, INK); line(c, x + 9.5, -33, x + 22, -33, 3, C.tactile);
    line(c, x + 9.5, -33, x + 3, -21, 5.4, INK); line(c, x + 9.5, -33, x + 3, -21, 2.6, C.tactile);
  }
}
const TRIKE = [['#d8342f', '#ffcf2e'], ['#1f8a5f', '#ffe9a8'], ['#2f62c9', '#ff9f43']];
function paintTricycle(c, v) {
  const [a, b] = TRIKE[v];
  wheel(c, 86, -13, 13); // front wheel of the motorcycle
  line(c, 86, -13, 76, -46, 7.5, INK); line(c, 86, -13, 76, -46, 3.4, '#c9c6da');
  poly(c, [52, -34, 76, -42, 80, -30, 66, -16, 50, -16], b);
  rr(c, 70, -50, 13, 11, 5, '#3a3560'); disc(c, 82, -45, 5.5, '#fff2b8'); line(c, 72, -50, 66, -58, 3.4, INK);
  // sidecar cabin
  c.beginPath(); c.moveTo(3, -14); c.lineTo(3, -58); c.quadraticCurveTo(4, -70, 18, -70); c.lineTo(58, -70); c.quadraticCurveTo(70, -68, 73, -54); c.lineTo(62, -36); c.lineTo(64, -14); c.closePath(); ink(c, a);
  c.save(); c.clip(); rect(c, 0, -31, 80, 7, b); rect(c, 0, -72, 80, 8, b); rect(c, 0, -18, 80, 6, 'rgba(26,22,48,.25)'); c.restore();
  passengers(c, 10, -59, 45, 24, 2, 0.72, v + 1);
  line(c, 3, -60, 73, -60, 0.01, INK);
  poly(c, [0, -66, 6, -73, 62, -73, 78, -62, 74, -59, 60, -66], C.white);
  rr(c, 16, -29, 36, 12, 3, C.white, 1.8); text(c, 'TODA 88', 34, -22.4, 10, INK, 32);
  wheel(c, 24, -11, 11); rr(c, 38, -13, 24, 5, 2, '#c9c6da', 1.8);
  disc(c, 6, -36, 3, C.danger, 1.4);
}
const JEEP = [['#d8342f', '#ffcf2e', '#2456b8', 'CUBAO'], ['#1f7fae', '#ff7a2f', '#ffe06a', 'DIVISORIA'], ['#2d9a62', '#ff5fa2', '#ffcf2e', 'ANTIPOLO']];
function paintJeepney(c, v) {
  const [a, b, d, sign] = JEEP[v];
  // hood and grille (faces right)
  c.beginPath(); c.moveTo(138, -14); c.lineTo(138, -48); c.lineTo(178, -44); c.quadraticCurveTo(188, -42, 188, -32); c.lineTo(188, -14); c.closePath(); ink(c, '#dfe4f2');
  rect(c, 142, -35, 42, 7, a); rect(c, 142, -27, 42, 4, b);
  for (let i = 0; i < 4; i++) line(c, 146 + i * 6, -41, 146 + i * 6, -37, 2, '#8f8fae');
  disc(c, 183, -30, 5.5, '#fff2b8'); rr(c, 178, -17, 13, 7, 2, '#c9c6da');
  c.beginPath(); c.moveTo(158, -46); c.quadraticCurveTo(162, -58, 170, -55); c.lineTo(168, -51); c.lineTo(166, -45); c.closePath(); ink(c, '#eef1fa', 1.8); // the little chrome horse
  // cabin
  c.beginPath(); c.moveTo(3, -14); c.lineTo(3, -72); c.quadraticCurveTo(3, -78, 10, -78); c.lineTo(130, -78); c.lineTo(146, -46); c.lineTo(146, -14); c.closePath(); ink(c, a);
  c.save(); c.clip();
  rect(c, 0, -40, 150, 8, d); rect(c, 0, -30, 150, 4, b);
  c.fillStyle = b; for (let i = 0; i < 9; i++) { c.beginPath(); c.moveTo(4 + i * 17, -12); c.lineTo(12 + i * 17, -25); c.lineTo(20 + i * 17, -12); c.fill(); }
  c.restore();
  passengers(c, 9, -71, 96, 28, 6, 0.66, v);
  for (let i = 1; i < 4; i++) line(c, 9 + i * 24, -71, 9 + i * 24, -43, 3, INK);
  poly(c, [111, -70, 127, -70, 138, -47, 111, -47], '#bfe0f5', 1.8); drawHead(c, 119, -55);
  // roof, luggage and signboard
  rr(c, -1, -83, 136, 9, 4, '#eef1fa'); rr(c, 8, -91, 26, 10, 3, '#a8763f', 1.8); rr(c, 36, -89, 18, 8, 3, '#5b4bd0', 1.8);
  rr(c, 60, -96, 70, 18, 3, C.white); text(c, sign, 95, -86.4, 15, '#b3201a', 62);
  for (let i = 0; i < 7; i++) disc(c, 10 + i * 20, -78.5, 2, i % 2 ? C.tactile : C.danger, 0);
  wheel(c, 32, -13, 13); wheel(c, 160, -13, 13);
  rr(c, -5, -18, 9, 9, 2, '#c9c6da', 1.8); disc(c, 4, -36, 3, C.danger, 1.4);
}
function drawHead(c, x, y) { disc(c, x, y, 6.5, '#b87a50', 1.6); c.beginPath(); c.arc(x, y - 1, 6.5, Math.PI, 0); c.fillStyle = '#241a22'; c.fill(); }
const BUS = [['#f3efe2', '#1f8a5f', 'QUIAPO'], ['#ffd75e', '#c23a2c', 'FAIRVIEW'], ['#dfe8f7', '#d0541f', 'BACLARAN']];
function paintBus(c, v) {
  const [a, b, sign] = BUS[v];
  c.beginPath(); c.roundRect(2, -114, 246, 102, [10, 16, 6, 5]); ink(c, a);
  c.save(); c.clip(); rect(c, 0, -52, 250, 14, b); rect(c, 0, -35, 250, 4, b); rect(c, 0, -20, 250, 12, 'rgba(26,22,48,.22)'); rect(c, 0, -116, 250, 7, 'rgba(255,255,255,.4)'); c.restore();
  rr(c, 12, -109, 150, 15, 3, '#241a22', 1.8); text(c, sign, 87, -101, 13, C.glow, 136);
  for (let i = 0; i < 4; i++) passengers(c, 10 + i * 39, -90, 35, 33, 3, 0.74, v + i * 2);
  // folding door, wedged open by people
  rr(c, 169, -92, 36, 78, 3, '#4b3a55'); c.save(); c.beginPath(); c.rect(170, -91, 34, 76); c.clip(); rect(c, 170, -91, 34, 30, '#8a6a4c');
  drawCommuter(c, 7, 'stand', 0, 179, -28, 0.86); drawCommuter(c, 4, 'stand', 0, 195, -30, 0.86); drawCommuter(c, 2, 'stand', 0, 186, -15, 0.86); c.restore();
  poly(c, [213, -92, 243, -92, 247, -58, 213, -58], '#bfe0f5'); drawHead(c, 229, -67); line(c, 219, -88, 215, -66, 3, 'rgba(255,255,255,.7)');
  disc(c, 243, -29, 5.5, '#fff2b8'); rr(c, 236, -17, 16, 8, 3, '#57527a'); rr(c, -2, -17, 14, 8, 3, '#57527a'); rect(c, 3, -48, 4, 10, C.danger);
  line(c, 246, -96, 252, -90, 3, INK); rr(c, 248, -91, 6, 14, 2, '#3a3560', 1.6);
  wheel(c, 48, -14, 14); wheel(c, 222, -14, 14);
}
/** The signature image: a white and blue car with one open door and a solid wall of people in it. */
function paintTrain(c, v) {
  rr(c, 4, -8, 162, 9, 2, '#3a3560'); // underframe
  c.beginPath(); c.roundRect(1, -110, 168, 104, [12, 12, 4, 4]); ink(c, C.train);
  c.save(); c.clip();
  rect(c, 0, -112, 170, 9, '#aab0c9'); rect(c, 0, -40, 170, 15, C.trainBlue); rect(c, 0, -23, 170, 3, C.trainBlue); rect(c, 0, -13, 170, 8, 'rgba(26,22,48,.2)');
  rect(c, 0, -103, 170, 3, 'rgba(255,255,255,.9)');
  c.restore();
  passengers(c, 6, -84, 26, 36, 2, 0.84, v + 2); passengers(c, 138, -84, 26, 36, 2, 0.84, v + 6);
  // door leaves, slid open
  rr(c, 33, -95, 9, 89, 2, '#c5cade', 1.8); rr(c, 128, -95, 9, 89, 2, '#c5cade', 1.8); rect(c, 35.5, -82, 4, 32, '#6d86b8'); rect(c, 130.5, -82, 4, 32, '#6d86b8');
  // the crush
  c.save(); c.beginPath(); c.rect(41, -95, 88, 90); c.clip();
  rect(c, 41, -95, 88, 90, '#5a3f38'); rect(c, 41, -95, 88, 12, '#ffe2a0');
  const rows = [[-37, 6, 0.92], [-24, 5, 0.98], [-11, 6, 1], [4, 5, 1.04]];
  for (let r = 0; r < 4; r++) {
    const [fy, n, sc] = rows[r];
    for (let i = 0; i < n; i++) drawCommuter(c, v * 3 + r * 5 + i * 7, 'stand', 0, 41 + (88 * (i + 0.5)) / n + (r % 2 ? 3 : -3), fy - ((i * 5) % 3) * 2, sc);
    if (r < 3) rect(c, 41, -95, 88, 90, 'rgba(40,24,52,.09)');
  }
  c.restore();
  c.beginPath(); c.rect(41, -95, 88, 90); ink(c, null, 2.4);
  // backpacks and arms that no longer fit
  rr(c, 33, -48, 16, 21, 6, '#c8452f'); rr(c, 35, -40, 11, 10, 3, '#e2664d', 1.5); rr(c, 121, -58, 16, 21, 6, '#1f7a68'); rr(c, 124, -50, 11, 10, 3, '#2f9d86', 1.5);
  line(c, 126, -72, 137, -80, 7.5, INK); line(c, 126, -72, 137, -80, 4.2, '#c98d62'); line(c, 45, -66, 34, -74, 7.5, INK); line(c, 45, -66, 34, -74, 4.2, '#a96b45');
  rr(c, 62, -108, 46, 10, 2, '#241a22', 1.6); text(c, 'SIKSIKAN', 85, -102.6, 8.5, C.glow, 42);
}
function paintCable(c) {
  c.beginPath(); c.ellipse(23, 1, 29, 6, 0, 0, 7); c.fillStyle = 'rgba(120,220,255,.5)'; c.fill(); c.lineWidth = 1.8; c.strokeStyle = '#c9f4ff'; c.stroke();
  const p = () => { c.beginPath(); c.moveTo(-6, -1); c.bezierCurveTo(4, -20, 14, 6, 20, -7); c.bezierCurveTo(24, -18, 33, 2, 36, -10); };
  p(); c.lineWidth = 9; c.strokeStyle = INK; c.stroke(); p(); c.lineWidth = 5; c.strokeStyle = '#ff5a3d'; c.stroke(); p(); c.setLineDash([5, 7]); c.lineCap = 'butt'; c.lineWidth = 5; c.strokeStyle = '#2a2540'; c.stroke(); c.setLineDash([]); c.lineCap = 'round';
  line(c, 36, -10, 41, -17, 3, '#ffb545'); line(c, 36, -10, 43, -11, 3, '#ffb545'); line(c, 36, -10, 34, -18, 3, '#ffb545');
}
function paintManhole(c) {
  c.beginPath(); c.ellipse(27, 1, 26, 8, 0, 0, 7); ink(c, '#a9a5c2'); c.beginPath(); c.ellipse(27, 1.5, 21, 5.6, 0, 0, 7); ink(c, '#07050f', 1.6);
  c.save(); c.translate(52, -7); c.rotate(-1.05); c.beginPath(); c.ellipse(0, 0, 15, 5, 0, 0, 7); ink(c, '#77728f'); c.beginPath(); c.ellipse(0, 0, 9, 2.6, 0, 0, 7); c.lineWidth = 1.4; c.stroke(); c.restore();
  rr(c, -12, -3, 25, 6, 2, '#e85a1e'); poly(c, [-7, -3, -2, -31, 3, -31, 8, -3], '#ff7a2f');
  poly(c, [-5, -12, -3.6, -20, 4.6, -20, 6, -12], '#fff', 0); c.beginPath(); c.moveTo(-7, -3); c.lineTo(-2, -31); c.lineTo(3, -31); c.lineTo(8, -3); ink(c, null);
}
function paintBarrier(c) {
  line(c, 5, 0, 9, -34, 7, INK); line(c, 5, 0, 9, -34, 3, '#e8e5f2'); line(c, 29, 0, 25, -34, 7, INK); line(c, 29, 0, 25, -34, 3, '#e8e5f2');
  for (let i = 0; i < 2; i++) { const y = -34 + i * 16; stripes(c, -3, y, 40, 11, C.white, C.danger, 7); c.beginPath(); c.roundRect(-3, y, 40, 11, 2); ink(c, null); }
}
function paintWarn(c) {
  c.beginPath(); c.moveTo(0, -13); c.lineTo(14, 11); c.lineTo(-14, 11); c.closePath(); c.lineWidth = 7; c.strokeStyle = INK; c.stroke(); c.lineWidth = 3; c.strokeStyle = C.danger; c.stroke(); c.fillStyle = C.tactile; c.fill();
  rr(c, -1.9, -6, 3.8, 9, 1.5, INK, 0); disc(c, 0, 7, 2.2, INK, 0);
}
function paintBadge(c, need, ok) {
  disc(c, 0, 2, 23, 'rgba(26,22,48,.45)', 0); disc(c, 0, 0, 22, ok ? '#1fa85c' : '#e0301f', 2.6); c.beginPath(); c.arc(0, 0, 18, 0, 7); c.lineWidth = 2.4; c.strokeStyle = '#fff'; c.stroke();
  text(c, need + '+', 0, 1.6, need > 9 ? 21 : 25, '#fff', 34);
}

// ---- terrain painters: origin = walking line, tiles repeat every TILE px ----
const TILE = 480, SLAB = 26;
function noise(n) { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); }
function paintStreet(c, wet) {
  const g = c.createLinearGradient(0, -11, 0, 15);
  if (wet) { g.addColorStop(0, '#8fb3cf'); g.addColorStop(0.3, '#6a93b8'); g.addColorStop(1, '#3f6488'); } else { g.addColorStop(0, '#77709c'); g.addColorStop(0.25, '#5d5782'); g.addColorStop(1, '#48426a'); }
  c.fillStyle = g; c.fillRect(-4, -11, TILE + 12, 26);
  rect(c, -4, -11, TILE + 12, 1.6, wet ? '#d3ecff' : '#a79fcb');
  if (wet) { for (let i = 0; i < 16; i++) { const x = 10 + noise(i) * (TILE - 70); rect(c, x, -6 + noise(i + 40) * 17, 16 + noise(i + 9) * 34, 1.5, 'rgba(226,243,255,.45)'); } }
  else {
    for (let i = 0; i < 4; i++) rect(c, 24 + i * 120, 4, 58, 3.4, 'rgba(255,246,214,.5)');
    // one glossy stretch per tile (30..290), the rest is matt: world.js puts its reflections only on the gloss
    const w = c.createLinearGradient(24, 0, 296, 0); w.addColorStop(0, 'rgba(48,40,84,0)'); w.addColorStop(0.14, 'rgba(48,40,84,.62)'); w.addColorStop(0.86, 'rgba(48,40,84,.62)'); w.addColorStop(1, 'rgba(48,40,84,0)');
    c.fillStyle = w; c.fillRect(24, -9, 272, 24);
    for (let i = 0; i < 4; i++) rect(c, 70 + i * 52, -6 + noise(i) * 14, 24, 1.3, 'rgba(190,180,236,.4)');
    for (let i = 0; i < 9; i++) rect(c, 312 + noise(i) * 150, -7 + noise(i + 5) * 18, 3, 1.4, 'rgba(40,34,70,.35)');
  }
  // kerb, then the ground in section: concrete, pipes, flooded drains
  rect(c, -4, 15, TILE + 12, 9, wet ? '#8f9fba' : '#a5a1bd'); rect(c, -4, 15, TILE + 12, 2, 'rgba(255,255,255,.35)'); rect(c, -4, 24, TILE + 12, 110, '#332c50'); rect(c, -4, 24, TILE + 12, 5, 'rgba(18,13,36,.55)');
  for (let i = 0; i < 8; i++) rect(c, i * 60 + 29, 15, 2, 9, 'rgba(26,22,48,.45)');
  c.fillStyle = 'rgba(122,109,168,.2)'; for (let r = 0; r < 4; r++) for (let i = 0; i < 8; i++) if (noise(r * 13 + i) > 0.42) c.fillRect(i * 60 + (r % 2) * 26 + 4, 33 + r * 15, 44, 9);
  rect(c, -4, 53, TILE + 12, 10, '#584f7d'); rect(c, -4, 54.5, TILE + 12, 2.4, 'rgba(200,190,240,.4)'); for (let i = 0; i < 3; i++) rr(c, 70 + i * 160, 50, 12, 16, 2, '#6a608f', 0);
  line(c, -4, -11, TILE + 8, -11, 2.2, INK); line(c, -4, 24.5, TILE + 8, 24.5, 2, INK);
}
function paintSlab(c) {
  const g = c.createLinearGradient(0, -10, 0, 6); g.addColorStop(0, '#c3bfd8'); g.addColorStop(1, '#9c98b8');
  c.fillStyle = g; c.fillRect(-4, -10, TILE + 12, 14);
  for (let i = 0; i < 8; i++) line(c, i * 60 + 18, -10, i * 60 + 12, 3, 1.2, 'rgba(90,86,117,.45)');
  for (let i = 0; i < 4; i++) { c.beginPath(); c.ellipse(70 + i * 118, -4, 30, 2.4, 0, 0, 7); c.fillStyle = 'rgba(255,255,255,.3)'; c.fill(); }
  rect(c, -4, 3, TILE + 12, 9, C.tactile); c.fillStyle = '#c98f10'; for (let i = 0; i < 48; i++) { c.fillRect(i * 10 + 3, 5, 4, 2); c.fillRect(i * 10 + 3, 8.6, 4, 2); }
  rect(c, -4, 12, TILE + 12, SLAB, C.concrete); rect(c, -4, 12, TILE + 12, 3, 'rgba(255,255,255,.28)'); rect(c, -4, 12 + SLAB - 8, TILE + 12, 8, C.concreteDark); rect(c, -4, 19, TILE + 12, 6, C.line);
  for (let i = 0; i < 4; i++) rect(c, i * 120 + 58, 12, 2, SLAB, 'rgba(26,22,48,.4)');
  line(c, -4, -10, TILE + 8, -10, 2.2, INK); line(c, -4, 12 + SLAB, TILE + 8, 12 + SLAB, 2.4, INK); line(c, -4, 12, TILE + 8, 12, 1.4, INK);
}
function paintBridge(c) {
  // railing stands behind the runners
  rect(c, -4, -46, TILE + 12, 4.5, '#5fae9f'); rect(c, -4, -30, TILE + 12, 2.6, '#47877f');
  for (let i = 0; i < 12; i++) rect(c, i * 40 + 18, -46, 4, 38, '#4f988c');
  for (let i = 0; i < 48; i++) if (i % 4 !== 1) rect(c, i * 10 + 9, -41, 1.5, 32, 'rgba(71,135,127,.75)');
  rect(c, -4, -47.2, TILE + 12, 1.6, 'rgba(214,255,245,.65)');
  rect(c, -4, -9, TILE + 12, 13, '#a9b5c9'); c.fillStyle = 'rgba(70,78,110,.5)'; for (let i = 0; i < 40; i++) { c.save(); c.translate(i * 12 + 4, -3 + (i % 2) * 4); c.rotate(i % 2 ? 0.7 : -0.7); c.fillRect(-3, -0.8, 6, 1.6); c.restore(); }
  rect(c, -4, 4, TILE + 12, 5, C.tactile); rect(c, -4, 9, TILE + 12, 7, '#3f8f82'); rect(c, -4, 29, TILE + 12, 6, '#3f8f82');
  for (let i = 0; i < 12; i++) { line(c, i * 40, 30, i * 40 + 20, 14, 4, '#357a70'); line(c, i * 40 + 20, 14, i * 40 + 40, 30, 4, '#357a70'); }
  line(c, -4, -9, TILE + 8, -9, 2.2, INK); line(c, -4, 9, TILE + 8, 9, 1.4, INK); line(c, -4, 35.5, TILE + 8, 35.5, 2.2, INK); line(c, -4, 16, TILE + 8, 16, 1.2, INK);
}
/** What is under a gap: the sunken tracks. */
function paintPit(c) {
  const g = c.createLinearGradient(0, -12, 0, 88); g.addColorStop(0, '#231a40'); g.addColorStop(0.5, '#120d25'); g.addColorStop(1, '#0a0716');
  c.fillStyle = g; c.fillRect(-4, -12, TILE + 12, 122);
  rect(c, -4, -12, TILE + 12, 4, '#4a3f72'); rect(c, -4, -8, TILE + 12, 2, '#0f0a20');
  for (let i = 0; i < 8; i++) rect(c, i * 60 + 10, -2, 2, 54, 'rgba(110,92,170,.17)');
  for (let i = 0; i < 16; i++) poly(c, [i * 30 + 4, 64, i * 30 + 18, 64, i * 30 + 14, 76, i * 30 - 4, 76], '#2d2440', 0);
  rect(c, -4, 61, TILE + 12, 2.4, '#7c74a0'); rect(c, -4, 74, TILE + 12, 3.4, '#a59dcb');
}
function paintPillar(c, h) {
  poly(c, [-34, 0, 34, 0, 22, 20, -22, 20], '#565175', 0); rect(c, -13, 18, 26, h, '#4d486b'); rect(c, -13, 18, 8, h, '#625d85'); rect(c, 7, 18, 6, h, '#3b3657'); rect(c, -13, 34, 26, 14, C.lineDeep);
}
function paintPost(c, h) { rect(c, -5, 0, 10, h, '#35655f'); rect(c, -5, 0, 3.4, h, '#4b8a80'); rect(c, -12, 0, 24, 6, '#35655f'); }
const BOARDS = [['SUSUNOD NA TREN', '25 MINUTO'], ['PASENSYA NA PO', 'DELAYED'], ['TREN PAPUNTANG', 'PUNO NA PO']];
function paintSign(c, idx, led) {
  line(c, -58, -88, -58, 0, 5, '#4d486b'); line(c, 58, -88, 58, 0, 5, '#4d486b');
  if (led >= 0) { rr(c, -70, -132, 140, 44, 4, '#1c1523', 2); text(c, BOARDS[led][0], 0, -120, 12, '#c98a34', 126); text(c, BOARDS[led][1], 0, -102, 20, C.glow, 126); return; }
  rr(c, -78, -132, 156, 44, 5, C.line, 2); rect(c, -76, -94, 152, 4, C.tactile);
  disc(c, -58, -112, 12, '#fff', 0); text(c, '2', -58, -110.8, 18, C.line);
  text(c, STATIONS[idx].toUpperCase(), 16, -111, 22, '#fff', 108);
}
function paintGapSign(c) { rr(c, -34, -13, 68, 26, 3, C.tactile, 2); text(c, 'MIND THE GAP', 0, 1, 13, INK, 60); }

// art slots
const A_STREET = 0, A_FLOOD = 1, A_SLAB = 2, A_BRIDGE = 3, A_PIT = 4, A_PIL1 = 5, A_POST = 7, A_GAP = 8, A_WARN = 9, A_BADGE = 100, A_OBS = 20, A_SIGN = 50;
const TYPES = Object.keys(OBSTACLES);
const PAINT = { turnstile: paintTurnstile, tricycle: paintTricycle, traindoor: paintTrain, jeepney: paintJeepney, bus: paintBus, cable: paintCable, manhole: paintManhole, barrier: paintBarrier };
function obstacleArt(type, variant) {
  const slot = A_OBS + TYPES.indexOf(type) * 3 + variant, d = OBSTACLES[type];
  return art[slot] || make(slot, d.w + 40, d.h + 40, 20, d.h + 26, PAINT[type], variant);
}
function tiles(ctx, s, x0, x1, y) { // world x0..x1, tile phase locked to the world so nothing ever shows a seam
  const sx = state.scrollX, a = Math.max(x0, sx - 16), b = Math.min(x1, sx + state.view.w + 16);
  for (let t = Math.floor(a / TILE); t * TILE < b; t++) {
    const l = Math.max(a, t * TILE), r = Math.min(b, t * TILE + TILE + 1); // 1px of overlap hides rounding
    if (r <= l) continue;
    ctx.drawImage(s.cv, (l - t * TILE + s.ox) * res, 0, (r - l) * res, s.cv.height, l - sx, y - s.oy, r - l, s.h);
  }
}
const signSlot = new Int32Array(8).fill(-1), signName = new Int32Array(8);
const SIGN_EVERY = 760;

function drawEnds(ctx, p) {
  const sx = state.scrollX, l = p.x - sx, r = l + p.w, W = state.view.w, y = p.y;
  const top = p.kind === 'street' ? -11 : p.kind === 'mrt' ? -10 : -9, bot = p.kind === 'street' ? VIEW_H - y + 2 : p.kind === 'mrt' ? 12 + SLAB : 35;
  const openL = l > -20 && l < W + 20 && !touches(p, p.x, -1), openR = r > -20 && r < W + 20 && !touches(p, p.x + p.w, 1);
  if (!openL && !openR) return;
  // yellow and black edge: the ground stops here
  const faceY = y + (p.kind === 'street' ? 15 : p.kind === 'mrt' ? 12 : 9), faceH = p.kind === 'street' ? 40 : bot - (faceY - y);
  for (let e = 0; e < 2; e++) {
    if (!(e ? openR : openL)) continue;
    const x = e ? r - 13 : l;
    ctx.fillStyle = C.tactile; ctx.fillRect(x, faceY, 13, faceH);
    ctx.fillStyle = INK; ctx.beginPath();
    for (let q = 0; q < faceH - 5; q += 14) { ctx.moveTo(x, faceY + q + 7); ctx.lineTo(x + 13, faceY + q); ctx.lineTo(x + 13, faceY + Math.min(faceH, q + 7)); ctx.lineTo(x, faceY + Math.min(faceH, q + 14)); }
    ctx.fill();
  }
  ctx.beginPath();
  if (openL) { ctx.moveTo(l, y + top); ctx.lineTo(l, y + bot); }
  if (openR) { ctx.moveTo(r, y + top); ctx.lineTo(r, y + bot); }
  ctx.lineWidth = 2.6; ctx.strokeStyle = INK; ctx.stroke();
}
function touches(p, x, side) {
  const ps = state.platforms;
  for (let i = 0; i < ps.length; i++) { const q = ps[i]; if (q !== p && q.tier === p.tier && (side > 0 ? q.x === x : q.x + q.w === x)) return true; }
  return false;
}
function drawSupports(ctx, p) {
  const sx = state.scrollX, every = p.tier === 1 ? 260 : 330, inset = p.tier === 1 ? 46 : 26;
  const s = p.tier === 1 ? art[A_PIL1] || make(A_PIL1, 72, 190, 36, 2, paintPillar, 190) : art[A_POST] || make(A_POST, 28, 290, 14, 2, paintPost, 290);
  const y = p.y + (p.tier === 1 ? 12 + SLAB : 35);
  let any = false;
  for (let x = Math.ceil((p.x + inset) / every) * every; x <= p.x + p.w - inset; x += every) { any = true; if (x > sx - 60 && x < sx + state.view.w + 60) blit(ctx, s, x - sx, y); }
  if (!any) blit(ctx, s, p.x + p.w / 2 - sx, y);
}
function blocked(x, y) { // no sign behind an obstacle: its number badge must stay clean
  const os = state.obstacles;
  for (let i = 0; i < os.length; i++) if (os[i].y === y && x > os[i].x - 100 && x < os[i].x + os[i].w + 100) return true;
  const ps = state.platforms;
  for (let i = 0; i < ps.length; i++) if (ps[i].tier === 2 && x > ps[i].x - 90 && x < ps[i].x + ps[i].w + 90) return true;
  return false;
}
function drawSigns(ctx, p) {
  const sx = state.scrollX;
  for (let n = Math.ceil((p.x + 130) / SIGN_EVERY); n * SIGN_EVERY <= p.x + p.w - 100; n++) {
    const x = n * SIGN_EVERY - sx;
    if (x < -100) continue;
    if (x > state.view.w + 100) break;
    const k = ((n % 8) + 8) % 8;
    if (signSlot[k] !== n) { signSlot[k] = n; signName[k] = blocked(n * SIGN_EVERY, p.y) ? -1 : state.stationIndex; } // a sign keeps the name it arrived with
    if (signName[k] < 0) continue;
    const led = n % 3 === 0 ? ((n / 3) | 0) % 3 : -1, slot = led >= 0 ? A_SIGN + 20 + led : A_SIGN + signName[k];
    blit(ctx, art[slot] || make(slot, 170, 142, 85, 138, paintSign, signName[k], led), x, p.y - 8);
  }
}
function drawChevrons(ctx, p) { // painted arrows: the way on is up
  const x = p.x + p.w - state.scrollX - 40, pulse = (state.time * 3) % 3;
  if (x < -200 || x > state.view.w + 200) return;
  ctx.lineWidth = 5; ctx.strokeStyle = C.tactile; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (let i = 0; i < 3; i++) {
    ctx.globalAlpha = (pulse | 0) === i ? 1 : 0.4;
    ctx.beginPath(); ctx.moveTo(x - 13, p.y - 20 - i * 16); ctx.lineTo(x, p.y - 32 - i * 16); ctx.lineTo(x + 13, p.y - 20 - i * 16); ctx.stroke();
  }
  ctx.globalAlpha = 1;
}
function drawRipples(ctx, p) { // moving water and little falls at the edges of flooded streets
  const sx = state.scrollX, l = Math.max(p.x + 14, sx - 20), r = Math.min(p.x + p.w - 14, sx + state.view.w + 20), t = state.time;
  ctx.beginPath();
  for (let n = Math.ceil(l / 74); n * 74 < r; n++) {
    const x = n * 74 - sx + Math.sin(t * 1.4 + n) * 9, y = p.y - 5 + (n % 4) * 4.5, w = 11 + Math.sin(t * 2.1 + n * 2) * 6;
    if (n * 74 + 30 > r) break;
    ctx.moveTo(x - w, y); ctx.quadraticCurveTo(x, y - 2.6, x + w, y);
  }
  ctx.lineWidth = 1.8; ctx.strokeStyle = 'rgba(232,247,255,.75)'; ctx.stroke();
}

function drawObstacle(ctx, o) {
  const s = obstacleArt(o.type, o.variant), x = o.x - state.scrollX, W = state.view.w, t = state.time;
  if (x > W + 60 || x + o.w < -600) return;
  if (o.cleared) { drawCleared(ctx, o, s, x); return; }
  // contact shadow
  if (o.kind === 'block') { ctx.fillStyle = 'rgba(18,13,36,.4)'; ctx.beginPath(); ctx.ellipse(x + o.w / 2, o.y + 1, o.w / 2 + 8, 6, 0, 0, 7); ctx.fill(); }
  const jig = o.type === 'traindoor' && !state.settings.reducedMotion ? Math.sin(t * 17) * 0.7 : 0; // the car strains
  blit(ctx, s, x + jig, o.y);
  if (o.type === 'traindoor') {
    const lit = (t * 2.2) % 1 < 0.55;
    for (let i = 0; i < 2; i++) {
      const lx = x + (i ? 118 : 52);
      if (lit) { ctx.fillStyle = 'rgba(255,207,46,.35)'; ctx.beginPath(); ctx.arc(lx, o.y - 103, 13, 0, 7); ctx.fill(); }
      ctx.fillStyle = lit ? '#ffe04a' : '#8a6a1c'; ctx.beginPath(); ctx.arc(lx, o.y - 103, 5, 0, 7); ctx.fill(); ctx.lineWidth = 1.8; ctx.strokeStyle = INK; ctx.stroke();
    }
  } else if (o.type === 'cable') drawSparks(ctx, x + 39, o.y - 13, t);
  else if (o.type === 'barrier') {
    const lit = (t * 2.6) % 1 < 0.5;
    if (lit) { ctx.fillStyle = 'rgba(255,120,40,.35)'; ctx.beginPath(); ctx.arc(x + 17, o.y - 39, 13, 0, 7); ctx.fill(); }
    ctx.fillStyle = lit ? '#ffb52e' : '#a5521c'; ctx.beginPath(); ctx.arc(x + 17, o.y - 39, 5, 0, 7); ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = INK; ctx.stroke();
  }
  if (o.kind === 'hazard') {
    const w = art[A_WARN] || make(A_WARN, 40, 40, 20, 21, paintWarn), k = 1 + Math.sin(t * 7) * 0.07;
    ctx.drawImage(w.cv, x + o.w / 2 - 20 * k, o.y - (o.type === 'manhole' ? 58 : o.h + 40) - 20 * k, w.w * k, w.h * k);
    return;
  }
  const ok = state.crowdCount >= o.need, slot = A_BADGE + o.need * 2 + (ok ? 1 : 0); // cached per number and colour
  const b = art[slot] || make(slot, 56, 56, 28, 27, paintBadge, o.need, ok), k = 1 + Math.sin(o.pop * Math.PI) * 0.35;
  const by = o.y - o.h - (o.type === 'jeepney' ? 34 : 29) + Math.sin(t * 3 + o.x) * 2.5;
  ctx.drawImage(b.cv, x + o.w / 2 - 28 * k, by - 27 * k, b.w * k, b.h * k);
}
function drawSparks(ctx, x, y, t) {
  const f = (t * 14) | 0;
  ctx.fillStyle = 'rgba(150,230,255,.28)'; ctx.beginPath(); ctx.arc(x, y, 19, 0, 7); ctx.fill();
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = noise(f * 3 + i) * 6.28, r = 11 + noise(f + i * 7) * 14, b = a + 0.5;
    ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(b) * r * 0.5, y + Math.sin(b) * r * 0.5); ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  ctx.lineWidth = 4; ctx.strokeStyle = '#35c4ff'; ctx.stroke(); ctx.lineWidth = 1.7; ctx.strokeStyle = '#fffbd0'; ctx.stroke();
}
function drawCleared(ctx, o, s, x) {
  const t = o.clearT, dir = o.clearDir || 1;
  let dx, dy, rot, a;
  if (o.shoved) { // tipped over the near edge, drops out of the picture
    dx = 50 * t * dir; dy = -210 * t + 900 * t * t; rot = 0.5 * t * dir; a = 1 - Math.max(0, t - 0.6) * 2.4;
  } else if (o.type === 'traindoor') { // doors shut, train leaves
    dx = 260 * t + 1500 * t * t; dy = Math.sin(t * 40) * Math.max(0, 5 - t * 14); rot = 0; a = 1 - Math.max(0, t - 0.55) * 2.2;
  } else { dx = (430 + 60000 / o.w) * t; dy = -(620 + 9000 / o.w) * t + 1150 * t * t; rot = (2.2 + 260 / o.w) * t; a = 1 - Math.max(0, t - 0.75) * 2.2; }
  if (a <= 0) return;
  const cy = o.h / 2;
  ctx.save(); ctx.globalAlpha = Math.min(1, a); ctx.translate(x + o.w / 2 + dx * dir, o.y - cy + dy); ctx.rotate(rot * dir);
  if (t < 0.12 && !o.shoved) ctx.scale(1 + (0.12 - t) * 1.6, 1 - (0.12 - t) * 1.2);
  blit(ctx, s, -o.w / 2, cy); ctx.restore();
}

export function drawLevel(ctx) {
  if (!res) dropArt();
  const ps = state.platforms, obs = state.obstacles, sx = state.scrollX, W = state.view.w;
  if (gaps.length || ps.length > 1) {
    tiles(ctx, art[A_PIT] || make(A_PIT, TILE + 6, 116, 2, 12, paintPit), sx - 16, sx + W + 16, STREET_Y);
    const g = art[A_GAP] || make(A_GAP, 74, 32, 37, 16, paintGapSign);
    for (let i = 0; i < gaps.length; i++) if (gaps[i].w > 84) blit(ctx, g, gaps[i].x + gaps[i].w / 2 - sx, 496);
  }
  for (let i = 0; i < ps.length; i++) if (ps[i].tier && ps[i].x < sx + W + 60 && ps[i].x + ps[i].w > sx - 60) drawSupports(ctx, ps[i]);
  for (let k = 0; k < 3; k++) for (let i = 0; i < ps.length; i++) {
    const p = ps[i];
    if (p.tier !== k || p.x > sx + W + 20 || p.x + p.w < sx - 20) continue;
    if (k === 1) drawSigns(ctx, p);
    const s = k === 1 ? art[A_SLAB] || make(A_SLAB, TILE + 6, 54, 2, 12, paintSlab)
      : k === 2 ? art[A_BRIDGE] || make(A_BRIDGE, TILE + 6, 86, 2, 48, paintBridge)
        : p.flooded ? art[A_FLOOD] || make(A_FLOOD, TILE + 6, 114, 2, 13, paintStreet, true) : art[A_STREET] || make(A_STREET, TILE + 6, 114, 2, 13, paintStreet, false);
    tiles(ctx, s, p.x, p.x + p.w, p.y);
    if (p.flooded) drawRipples(ctx, p);
    if (p.mark) drawChevrons(ctx, p);
    drawEnds(ctx, p);
  }
  if (surface.paint) surface.paint(ctx);
  for (let i = obs.length - 1; i >= 0; i--) drawObstacle(ctx, obs[i]);
}
