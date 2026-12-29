import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MODE, TIER_Y, STREET_Y, TIER_STEP, ANCHOR_X, BODY_W, STEP_UP, DEATH_Y, JUMP_V, GRAVITY, HOLD_GRAVITY, HOLD_MAX, TAP_MIN, MAX_FALL,
  OBSTACLES, HORDE_SPREAD, WAVE_FOLLOW, airTime, jumpPeak, maxGap, speedAt,
} from '../src/config.js';
import { state, on, resetRun } from '../src/state.js';
import { CHUNKS, buildChunk, needAt, ECONOMY, initLevel, resetLevel, updateLevel, seedLevel, mulberry } from '../src/level.js';

initLevel();
const spawns = [];
let doors = 0;
on('spawn', (s) => spawns.push({ kind: s.kind, x: s.x, y: s.y, t: state.runTime + (s.x - state.scrollX - ANCHOR_X) / state.speed }));
on('traindoor:near', () => { doors++; });

function begin(seed, mode = MODE.PLAYING) {
  state.mode = MODE.MENU; resetRun(); seedLevel(seed); resetLevel(); state.mode = mode; state.view.w = 1170; spawns.length = 0; doors = 0;
}
function tick(dt, speed = speedAt(state.runTime)) { state.runTime += dt; state.speed = speed; state.scrollX += speed * dt; updateLevel(dt); }

/** Every rule a stretch of level must obey. `slack` allows for speed rising between building and arriving. */
function check(L, s, where, slack = 1) {
  const P = L.platforms, O = L.obstacles;
  const at = (x, tier) => P.find((p) => p.tier === tier && x >= p.x && x <= p.x + p.w);
  for (const p of P) { assert.ok(p.w > 0, where); assert.equal(p.y, TIER_Y[p.tier]); }
  for (let i = 1; i < P.length; i++) assert.ok(P[i].x >= P[i - 1].x, where + ' platforms sorted');
  // where one surface ends there must be a fair way on
  for (const p of P) {
    const end = p.x + p.w;
    if (end >= L.length - 1) continue;
    const ways = P.filter((q) => q !== p && q.x + q.w > end + 1).map((q) => ({ q, rise: p.y - q.y, gap: q.x - end }));
    const fair = ways.some(({ rise, gap }) => rise <= TIER_STEP && (gap <= 0 || gap <= maxGap(s, rise)));
    assert.ok(fair, `${where} no way on at ${end} tier ${p.tier}`);
  }
  for (const o of O) {
    const def = OBSTACLES[o.type], n = `${where} ${o.type}@${o.x}`;
    assert.equal(o.w, def.w); assert.equal(o.h, def.h); assert.equal(o.need, def.need || 0);
    const tier = TIER_Y.indexOf(o.y), p = at(o.x, tier);
    assert.ok(p, n + ' has ground');
    // walk over touching pieces (dry and flooded street) to find the real start and end of the ground
    let a = p.x, b = p.x + p.w;
    for (const q of P) if (q.tier === tier && q.x === b) b = q.x + q.w;
    for (const q of [...P].reverse()) if (q.tier === tier && q.x + q.w === a) a = q.x;
    if (a > 0) assert.ok(o.x - a >= s * 0.9 * slack, `${n} too close to landing ${o.x - a}`);
    if (b < L.length - 1) assert.ok(b - (o.x + o.w) >= s * 0.9 * slack, `${n} too close to gap ${b - o.x - o.w}`);
    // people dropping off the end of a higher route land clear of it
    for (const q of P) { const e = q.x + q.w; if (q.y < o.y && e <= o.x) assert.ok(o.x - e >= s * 0.9 * slack, `${n} under a drop ${o.x - e}`); if (q.y < o.y) assert.ok(!(e > o.x && e < o.x + o.w), `${n} drop lands on it`); }
    for (const r of O) if (r !== o && r.y === o.y && r.x > o.x) assert.ok(r.x - (o.x + o.w) >= s * slack, `${n} too close to ${r.type}`);
    if (o.kind === 'block') { assert.ok(jumpPeak(HOLD_MAX) > o.h + 20, n); assert.ok(airTime(HOLD_MAX, o.h) > 0); }
  }
  for (const q of L.spawns) {
    const tier = TIER_Y.indexOf(q.y), p = at(q.x, tier);
    assert.ok(p, `${where} ${q.kind} stands on something`);
    for (const o of O) if (o.y === q.y) assert.ok(q.x < o.x - 24 || q.x > o.x + o.w + 24, `${where} ${q.kind} inside ${o.type}`);
  }
}

test('chunk list', () => {
  assert.ok(CHUNKS.length >= 14);
  assert.equal(new Set(CHUNKS.map((c) => c.id)).size, CHUNKS.length);
});
test('every chunk is fair at every speed, for many seeds', () => {
  for (const c of CHUNKS) for (let s = 300; s <= 560; s += 20) for (let k = 1; k <= 40; k++) check(buildChunk(c.id, s, mulberry(k * 977 + s)), s, `${c.id}/${s}/${k}`);
});
test('every legal join is fair', () => {
  for (const a of CHUNKS) for (const b of CHUNKS) if (a.exit === b.enter) for (const s of [300, 430, 560]) for (let k = 1; k <= 4; k++) {
    const r = mulberry(k * 31 + s), A = buildChunk(a.id, s, r), B = buildChunk(b.id, s, r), shift = (o) => ({ ...o, x: o.x + A.length });
    const J = { length: A.length + B.length, platforms: [...A.platforms, ...B.platforms.map(shift)], obstacles: [...A.obstacles, ...B.obstacles.map(shift)], spawns: [...A.spawns, ...B.spawns.map(shift)] };
    J.platforms.sort((p, q) => p.x - q.x);
    check(J, s, `${a.id}+${b.id}/${s}`);
  }
});
test('the tail of the horde clears the gaps too', () => {
  for (const c of CHUNKS) for (const s of [300, 430, 560]) for (let k = 1; k <= 20; k++) for (const g of buildChunk(c.id, s, mulberry(k)).gaps) {
    assert.ok(g.w >= 55, `${c.id} gap is visible: ${g.w}`);
    assert.ok(g.w + HORDE_SPREAD * (1 - WAVE_FOLLOW) < s * airTime(HOLD_MAX, TIER_STEP) || g.w <= maxGap(s, 0), c.id);
  }
});

// ---- a lone commuter on the real, generated level --------------------------------------------------------------
// Exact forward search: every surface that can be stood on at each decision tick, over all presses (none, tap, half, full hold).
const DT = 1 / 60, HOLDS = [TAP_MIN, 0.1, 0.18, 0.27, HOLD_MAX];
function survives(seed, seconds, grid) { // grid = ticks between decisions: 6 = reacts only every 0.1 s
  begin(seed); tick(0);
  const T = Math.ceil(seconds / DT), xs = [];
  { let x = ANCHOR_X, t = 0; for (let i = 0; i <= T + 200; i++) { xs.push(x); t += DT; x += speedAt(t) * DT; } }
  const alive = Array.from({ length: T + 200 }, () => null);
  alive[0] = new Set([STREET_Y]);
  const hw = BODY_W / 2;
  const hit = (x, y) => { // 1 = dead or blocked
    for (const o of state.obstacles) {
      const inset = o.kind === 'hazard' ? 6 : 0;
      if (x + hw > o.x + inset && x - hw < o.x + o.w - inset && y > o.y - o.h + (o.kind === 'block' ? STEP_UP : 0) && y - 50 < o.y) return true;
    }
    return false;
  };
  const floor = (x, y0, y1) => { // highest top crossed while falling from y0 to y1
    let best = Infinity;
    for (const p of state.platforms) if (x >= p.x && x <= p.x + p.w && y0 <= p.y + 0.01 && y1 >= p.y && p.y < best) best = p.y;
    for (const o of state.obstacles) if (o.kind === 'block' && x + hw > o.x && x - hw < o.x + o.w) { const r = o.y - o.h; if (y0 <= r + STEP_UP && y1 >= r && r < best) best = r; }
    return best;
  };
  const fly = (i, y, vy, hold) => {
    let t = 0;
    for (let j = i + 1; j < xs.length; j++) {
      let left = DT, prev = y;
      while (left > 1e-9) { const holding = t < hold - 1e-9, step = holding ? Math.min(left, hold - t) : left, g = holding ? HOLD_GRAVITY : GRAVITY; y += vy * step + g * step * step / 2; vy = Math.min(MAX_FALL, vy + g * step); t += step; left -= step; }
      const x = xs[j];
      if (vy > 0) { const f = floor(x, prev, y); if (f < Infinity) { if (hit(x, f)) return; (alive[j] ||= new Set()).add(f); return; } }
      if (y > DEATH_Y || hit(x, y)) return;
    }
  };
  let last = 0;
  for (let i = 0; i < T; i++) {
    if (i) tick(DT);
    const set = alive[i];
    if (!set) continue;
    last = i;
    for (const y of set) {
      const x = xs[i + 1];
      const stand = state.platforms.some((p) => p.y === y && x >= p.x && x <= p.x + p.w) || state.obstacles.some((o) => o.kind === 'block' && Math.abs(o.y - o.h - y) < 0.01 && x + hw > o.x && x - hw < o.x + o.w);
      if (stand) { if (!hit(x, y)) (alive[i + 1] ||= new Set()).add(y); } else fly(i, y, 0, 0);
      if (i % grid === 0) for (const h of HOLDS) fly(i, y, -JUMP_V, h);
    }
    alive[i] = null;
  }
  return last * DT;
}
test('a lone commuter can survive five minutes of the real level', () => {
  for (let seed = 1; seed <= 12; seed++) assert.ok(survives(seed, 300, 1) > 299.5, 'seed ' + seed);
});
test('the search is honest: without jumping nobody lasts', () => {
  for (let seed = 1; seed <= 10; seed++) { const t = survives(seed, 60, 1e9); assert.ok(t < 20, 'ran through ' + t); }
});
test('even deciding only ten times a second', () => {
  for (let seed = 20; seed <= 60; seed++) { const t = survives(seed, 180, 6); assert.ok(t > 179.5, `seed ${seed} stuck at ${t}`); }
});

test('gaps are honest: a tap that saves the front saves the tail, except the marked long ones', () => {
  for (const c of CHUNKS) for (const s of [300, 430, 560]) for (let k = 1; k <= 20; k++) for (const g of buildChunk(c.id, s, mulberry(k)).gaps) assert.ok(g.w <= s * 0.43, c.id + ' ' + g.w / s);
});
test('badges grow with the run, small ones do not', () => {
  assert.deepEqual([0, 69, 71, 111, 161].map((t) => needAt('bus', t)), [12, 12, 16, 20, 28]);
  assert.deepEqual([0, 79, 81, 141].map((t) => needAt('traindoor', t)), [8, 8, 12, 18]);
  for (const t of [0, 100, 300]) { assert.equal(needAt('turnstile', t), 4); assert.equal(needAt('cable', t), 0); }
});
test('live level: intro, spacing, boxes, supply, badges, pools', () => {
  const SECS = 200, runs = 25, bucket = new Array(20).fill(0), seen = new Set(); let late12 = 0, late8 = 0, fewBox = 99, fewDoor = 99;
  for (let seed = 1; seed <= runs; seed++) {
    begin(seed); tick(0);
    let door = 0, first8 = 0, first12 = 0; const known = new Set();
    for (let i = 0; i < SECS * 30; i++) {
      tick(1 / 30);
      for (let k = 1; k < state.platforms.length; k++) assert.ok(state.platforms[k].x >= state.platforms[k - 1].x);
      for (const o of state.obstacles) {
        const key = o.type + o.x; if (known.has(key)) continue; known.add(key); seen.add(o.type);
        assert.ok(o.x > 1300, 'intro is clear');
        const eta = state.runTime + (o.x - state.scrollX - ANCHOR_X) / state.speed, base = OBSTACLES[o.type];
        assert.ok(o.need === needAt(o.type, eta) || o.need === needAt(o.type, eta - 2) || o.need === needAt(o.type, eta + 2), `${o.type} need ${o.need} at ${eta}`);
        assert.equal(o.loss, o.need > base.need ? Math.round(o.need / 3) : base.loss || 0);
        if (base.need === 8 && !first8) first8 = eta; if (base.need === 12 && !first12) first12 = eta;
        if (o.type === 'traindoor') door++;
      }
      assert.ok(state.platforms.length < 24 && state.obstacles.length < 16, 'pools stay small');
      const p = state.platforms.reduce((m, q) => Math.max(m, q.x + q.w), 0); assert.ok(p > state.scrollX + state.view.w + 300, 'never runs out');
    }
    assert.ok(first8 > 19 && first8 < 60, 'first 8+ at ' + first8); assert.ok(first12 > 44 && first12 <= 61, 'first 12+ at ' + first12);
    late12 = Math.max(late12, first12); late8 = Math.max(late8, first8); fewDoor = Math.min(fewDoor, door);
    assert.ok(doors >= door - 2 && doors <= door);
    const boxes = spawns.filter((s) => s.kind === 'box'); fewBox = Math.min(fewBox, boxes.length);
    for (let i = 1; i < boxes.length; i++) assert.ok(boxes[i].t - boxes[i - 1].t > 13, 'boxes ' + (boxes[i].t - boxes[i - 1].t));
    for (const q of spawns) if (q.kind === 'recruit') bucket[Math.min(19, (q.t / 10) | 0)]++;
  }
  const rate = (a, b) => bucket.slice(a, b).reduce((x, y) => x + y, 0) / runs / (b - a), start = rate(0, 3), end = rate(10, 19), q = ECONOMY.supply;
  console.log('recruits per 10 s:', start.toFixed(1), 'then', rate(3, 9).toFixed(1), 'then', end.toFixed(1), '| latest first 8+', late8.toFixed(0), 'latest first 12+', late12.toFixed(0), 'fewest boxes', fewBox, 'fewest train doors', fewDoor);
  assert.ok(Math.abs(start - q[1] * 10) < 1.6, 'early supply ' + start); assert.ok(Math.abs(end - q[3] * 10) < 0.8, 'late supply ' + end);
  assert.ok(fewDoor >= 4 && fewBox >= 5);
  assert.equal(seen.size, Object.keys(OBSTACLES).length);
});
test('menu is an endless empty street', () => {
  begin(3, MODE.MENU);
  for (let i = 0; i < 4000; i++) tick(1 / 30, 90);
  assert.equal(state.platforms.length, 1); assert.equal(state.obstacles.length, 0); assert.equal(spawns.length, 0);
  const p = state.platforms[0]; assert.equal(p.y, STREET_Y); assert.ok(p.x <= state.scrollX && p.x + p.w > state.scrollX + state.view.w);
});
