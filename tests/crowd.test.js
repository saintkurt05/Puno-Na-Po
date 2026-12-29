import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../src/config.js';
import { state, on, emit, resetRun } from '../src/state.js';
import { initCrowd, resetCrowd, updateCrowd, drawCrowd } from '../src/crowd.js';

const S = C.STREET_Y;
initCrowd();
const log = [];
for (const t of ['jump', 'land', 'crowd', 'lost', 'smash', 'impact', 'hazard', 'crowd:empty', 'popup']) on(t, (e) => log.push({ t, e }));
on('crowd', () => assert.equal(state.crowdCount, state.runners.length));
const of = (t) => log.filter((l) => l.t === t);

const plat = (x, w, y = S) => ({ x, w, y, tier: 0, kind: 'street', flooded: false, seed: 1 });
const thing = (type, x, y = S) => ({ type, x, y, need: 0, loss: 0, bonus: 0, cap: 0, cleared: false, clearT: 0, clearDir: 1, variant: 0, ...C.OBSTACLES[type] });
const front = () => state.scrollX + C.ANCHOR_X;

function step(speed, dt) {
  state.speed = speed; state.scrollX += speed * dt; state.runTime += dt;
  updateCrowd(dt);
  assert.equal(state.crowdCount, state.runners.length);
}
function begin(n = 1, { platforms = [plat(-2000, 1e6)], obstacles = [], speed = 300 } = {}) {
  resetRun(); resetCrowd();
  state.mode = 'PLAYING';
  state.platforms = [plat(-2000, 1e6)]; state.obstacles = [];
  for (let i = 1; i < n; i++) emit('recruit', { x: front() - Math.min(200, i * 5), y: S, look: i, reason: 'surge' });
  for (let i = 0; i < 240; i++) step(speed, 1 / 60);
  // Settled: move the horde back to the origin of the scene under test without disturbing it.
  const back = state.scrollX;
  state.scrollX = 0; updateCrowd(0);
  for (const r of state.runners) { r.x -= back; r.prevX -= back; }
  state.platforms = platforms; state.obstacles = obstacles;
  log.length = 0;
  assert.equal(state.crowdCount, n);
}
/** Run until the front is at x, landing on it exactly with a short last step. */
function runTo(x, speed, dt) {
  while (front() + speed * dt < x) step(speed, dt);
  const rest = (x - front()) / speed;
  if (rest > 1e-9) step(speed, rest);
}
const run = (s, speed, dt = 1 / 60) => { for (let i = 0; i < Math.round(s / dt); i++) step(speed, dt); };
function jump(hold, speed, dt = 1 / 60) { emit('jump:press'); run(hold, speed, dt); emit('jump:release'); }

for (const fps of [30, 60, 120]) {
  test(`arc matches jumpPeak and airTime at ${fps} fps, for the leader and the tail`, () => {
    const dt = 1 / fps;
    for (const hold of [0, 0.1, 0.2, C.HOLD_MAX, 0.6]) {
      begin(10);
      const watch = [state.runners[0], state.runners[9]].map((r) => ({ r, min: S, air: 0 }));
      emit('jump:press');
      let t = 0, released = false;
      for (; t < 2; t += dt) {
        if (!released && t >= hold - 1e-9) { emit('jump:release'); released = true; }
        step(300, dt);
        for (const w of watch) { w.min = Math.min(w.min, w.r.y); if (!w.r.grounded) w.air += dt; }
      }
      const used = Math.ceil(hold / dt - 1e-9) * dt; // release is seen on a frame edge
      for (const w of watch) {
        // Sampled apex: at most g*(dt/2)^2/2 below the true one.
        assert.ok(Math.abs(S - w.min - C.jumpPeak(used)) <= C.GRAVITY * dt * dt / 8 + 1e-6, `peak ${S - w.min} vs ${C.jumpPeak(used)}`);
        assert.ok(Math.abs(w.air - C.airTime(used)) <= dt + 1e-6, `air ${w.air} vs ${C.airTime(used)}`);
      }
    }
  });
}

test('the jump is a wave: the tail leaves later, from nearly the same spot', () => {
  begin(48);
  const took = new Map(), x0 = front();
  emit('jump:press');
  for (let i = 0; i < 90; i++) {
    step(300, 1 / 120);
    for (const r of state.runners) if (!r.grounded && !took.has(r)) took.set(r, { t: i / 120, x: r.x });
  }
  emit('jump:release');
  const all = state.runners.map((r) => took.get(r));
  assert.ok(all.every(Boolean));
  assert.equal(all[0].t, 0);
  const lag = all[47].t, want = C.HORDE_SPREAD / 300 * C.WAVE_FOLLOW;
  assert.ok(Math.abs(lag - want) < 0.03, `tail lag ${lag} vs ${want}`);
  for (let i = 1; i < 48; i++) assert.ok(all[i].t >= all[i - 1].t - 1 / 120, 'front to back');
  for (const a of all) assert.ok(a.x > x0 - 36 && a.x < x0 + 6, `take-off at ${a.x - x0}`);
});

for (const speed of [300, 560]) for (const n of [1, 10, 48]) for (const rise of [0, C.TIER_STEP]) {
  test(`${n} commuters clear maxGap at ${speed} (rise ${rise}) from anywhere in the window`, () => {
    const gap = C.maxGap(speed, rise), edge = 1200;
    for (const dt of [1 / 30, 1 / 60]) for (const early of [0, 0.05, 0.1, 0.15, 0.2]) {
      begin(n, { speed, platforms: [plat(-2000, 2000 + edge), plat(edge + gap, 3000, S - rise)] });
      runTo(edge - early * speed, speed, dt);
      jump(0.5, speed, dt);
      run(1.6, speed, dt);
      assert.equal(state.crowdCount, n, `early ${early}, dt ${dt}`);
      assert.ok(state.runners.every((r) => r.grounded && r.y === S - rise));
    }
  });
}

test('rapid tapping: every commuter replays every hop', () => {
  begin(20);
  const hops = new Map(state.runners.map((r) => [r, 0])), was = new Map();
  for (let i = 0; i < 300; i++) {
    if (i < 200 && i % 5 === 0) emit('jump:press');
    if (i < 200 && i % 5 === 2) emit('jump:release');
    step(300, 1 / 60);
    for (const r of state.runners) { if (r.vy < -300 && !(was.get(r) < -300)) hops.set(r, hops.get(r) + 1); was.set(r, r.vy); }
  }
  const counts = [...hops.values()];
  assert.ok(counts[0] >= 5);
  for (const c of counts) assert.ok(Math.abs(c - counts[0]) <= 1, counts.join());
  assert.ok(state.runners.every((r) => r.grounded && !r.held));
});

test('coyote and buffer', () => {
  const speed = 300;
  begin(1, { platforms: [plat(-2000, 2600), plat(800, 3000)] });
  runTo(600 + 8 + 0.06 * speed, speed, 1 / 60);
  jump(0.4, speed); run(1, speed);
  assert.equal(state.crowdCount, 1, 'late press still jumps');

  begin(1);
  jump(0, speed);
  run(C.airTime(0) - 0.08, speed);
  emit('jump:press'); run(0.02, speed); emit('jump:release');
  run(0.3, speed);
  assert.equal(of('jump').length, 2, 'early press counts on landing');
  run(1, speed);
  assert.equal(of('jump').length, 2);
});

test('falls take only those who fall; the run ends once, at zero', () => {
  begin(10, { platforms: [plat(-2000, 2600), plat(700, 3000)] });
  // Leader and a few run off the edge before the press; the rest jump.
  runTo(600 + 90, 300, 1 / 60);
  jump(0.4, 300); run(2, 300);
  assert.ok(state.crowdCount > 0 && state.crowdCount < 10, `left ${state.crowdCount}`);
  assert.equal(of('crowd:empty').length, 0);
  assert.equal(of('lost').length, 10 - state.crowdCount);
  assert.equal(state.commutersLeftBehind, 10 - state.crowdCount);
  assert.ok(of('lost').every((l) => l.e.reason === 'fall'));
  assert.ok(of('popup').length >= 1 && of('popup').length <= 3);
  assert.ok(Math.abs(state.runners[0].x - front()) < 1, 'next commuter eased to the front');

  state.platforms = []; run(3, 300);
  assert.equal(state.crowdCount, 0);
  assert.equal(of('crowd:empty').length, 1);
  assert.equal(log.at(-1).t, 'crowd:empty');
  assert.equal(state.peakCrowd, 10);
});

test('after losing the leader nobody teleports and the new leader answers at once', () => {
  begin(10);
  state.runners[0].y = C.DEATH_Y + 5; state.runners[0].grounded = false;
  let prev = new Map(state.runners.map((r) => [r, r.x]));
  for (let i = 0; i < 60; i++) {
    step(300, 1 / 60);
    for (const r of state.runners) { const d = r.x - prev.get(r); assert.ok(d >= 0 && d < 12, `moved ${d}`); prev.set(r, r.x); }
    if (i === 3) { emit('jump:press'); step(300, 1 / 60); assert.ok(!state.runners[0].grounded); emit('jump:release'); prev = new Map(state.runners.map((r) => [r, r.x])); }
  }
  assert.equal(state.crowdCount, 9);
});

for (const type of ['turnstile', 'tricycle', 'traindoor', 'jeepney', 'bus']) {
  const { need, loss, bonus } = C.OBSTACLES[type];
  test(`${type}: ${need} push through, ${need - 1} do not`, () => {
    for (const dt of [1 / 30, 1 / 60]) for (const speed of [300, 560]) {
      begin(need, { speed, obstacles: [thing(type, 900)] });
      run(3, speed, dt);
      assert.equal(state.crowdCount, need);
      assert.equal(of('smash').length, 1); assert.equal(of('impact').length, 0);
      assert.equal(of('smash')[0].e.bonus, bonus);
      assert.ok(state.obstacles[0].cleared);

      begin(need - 1, { speed, obstacles: [thing(type, 900)] });
      run(3, speed, dt);
      assert.equal(state.crowdCount, Math.max(0, need - 1 - loss));
      assert.equal(of('impact').length, 1); assert.equal(of('smash').length, 0);
      assert.ok(state.obstacles[0].cleared);
      assert.equal(of('popup')[0].e.text, `KULANG! ${need}+`);
      assert.equal(of('popup')[1].e.text, `-${loss}`);
    }
  });
  test(`${type}: a hold jump lands on the roof and runs off the end`, () => {
    for (const speed of [300, 560]) {
      begin(need - 1, { speed, obstacles: [thing(type, 1200)] });
      runTo(1200 - 0.27 * speed, speed, 1 / 60);
      jump(0.5, speed);
      let roof = false;
      for (let i = 0; i < 150; i++) { step(speed, 1 / 60); roof ||= state.runners[0].grounded && state.runners[0].y === S - C.OBSTACLES[type].h; }
      assert.equal(state.crowdCount, need - 1, `speed ${speed}`);
      assert.equal(of('impact').length, 0);
      if (C.OBSTACLES[type].w > 150 && speed === 300) assert.ok(roof);
    }
  });
}

test('bonus recruits asked for during the smash are added safely', () => {
  const offSmash = on('smash', (e) => { for (let i = 0; i < e.bonus; i++) emit('recruit', { x: e.x, y: e.y, look: i, reason: 'bonus' }); });
  begin(8, { obstacles: [thing('traindoor', 900)] });
  run(4, 300);
  offSmash();
  assert.equal(state.crowdCount, 10); assert.equal(state.peakCrowd, 10);
  assert.ok(state.runners.every((r) => r.grounded && r.y === S));
});

test('hazards take one each up to the cap, and recycled objects start fresh', () => {
  for (const type of ['cable', 'manhole', 'barrier']) {
    const o = thing(type, 900);
    begin(10, { obstacles: [o] });
    run(3, 300);
    assert.equal(state.crowdCount, 10 - o.cap, type);
    assert.ok(o.cleared);
    assert.equal(of('hazard').length, 1);
    o.cleared = false; o.x = front() + 400; run(3, 300);
    assert.equal(state.crowdCount, 10 - 2 * o.cap, type);

    begin(48, { obstacles: [thing(type, 900)] });
    runTo(900 - 45, 300, 1 / 60); jump(0.05, 300); run(2, 300);
    assert.equal(state.crowdCount, 48, `${type}: a tap clears it`);
  }
});

test('express: nobody is lost over gaps, blocks or hazards, nor after it runs out mid-gap', () => {
  begin(20, { platforms: [plat(-2000, 2600, S), plat(3000, 5000, S)], obstacles: [thing('barrier', 400), thing('bus', 3200)] });
  state.power.type = 'express';
  run(3.2, 560);
  assert.ok(front() > 1500 && front() < 2700);
  assert.ok(state.runners.every((r) => r.y === S));
  state.power.type = null;
  jump(0.2, 560); run(1.6, 560);
  assert.equal(of('lost').filter((l) => l.e.reason === 'fall').length, 0);
  run(3, 560);
  assert.equal(of('smash').length, 2); // barrier under express, bus by 20 people
  assert.equal(state.crowdCount, 20);
  state.platforms = []; run(3, 300);
  assert.equal(state.crowdCount, 0, 'the safety is gone after real ground');
});

test('express: runs on at tier height across a pit, drops to a street that exists, rescues the falling', () => {
  begin(6, { platforms: [plat(-2000, 2600, S), plat(400, 400, 352)] });
  runTo(395, 300, 1 / 60); jump(0.4, 300);
  state.power.type = 'express';
  run(2.5, 300);
  assert.ok(state.runners.every((r) => r.y === 352 && r.grounded));
  state.platforms.push(plat(front(), 5000, S));
  run(2, 300);
  assert.ok(state.runners.every((r) => r.y === S));

  begin(3, { platforms: [plat(-2000, 2400, S)] });
  while (state.runners[0].y < 560) step(300, 1 / 60);
  state.power.type = 'express'; run(1, 300);
  assert.equal(state.crowdCount, 3);
  assert.ok(state.runners.every((r) => r.y === S));
  state.power.type = null;
});

test('glide: holding caps the fall and crosses a gap far past maxGap; letting go falls', () => {
  begin(12, { platforms: [plat(-2000, 2600), plat(1500, 3000)] });
  state.power.type = 'glide';
  runTo(590, 300, 1 / 60);
  emit('jump:press');
  let seen = false;
  for (let i = 0; i < 260; i++) {
    step(300, 1 / 60);
    for (const r of state.runners) if (!r.grounded && r.vy > 0) { seen = true; assert.ok(r.vy <= C.GLIDE_VY + 1e-9); }
  }
  emit('jump:release');
  assert.ok(seen); assert.ok(C.maxGap(300) < 900);
  assert.equal(state.crowdCount, 12);
  begin(1); state.power.type = 'glide';
  emit('jump:press'); run(0.8, 300); emit('jump:release'); run(0.1, 300);
  assert.ok(state.runners[0].vy > 200 || state.runners[0].grounded);
  state.power.type = null;
});

test('recruits walk in from where they stood, and MAX_CROWD holds', () => {
  begin(1);
  emit('recruit', { x: front() + 20, y: S, look: 3, reason: 'stranded' });
  const r = state.runners[1];
  assert.equal(r.x, front() + 20);
  let prev = r.x;
  for (let i = 0; i < 90; i++) { step(300, 1 / 60); assert.ok(r.x > prev && r.x - prev < 10); prev = r.x; }
  assert.ok(Math.abs(front() - r.x - C.HORDE_SPACING) < 7);
  for (let i = 0; i < 80; i++) emit('recruit', { x: front(), y: S, look: i, reason: 'surge' });
  assert.equal(state.crowdCount, C.MAX_CROWD);
  assert.equal(state.peakCrowd, C.MAX_CROWD);
  run(4, 300);
  for (const q of state.runners) assert.ok(front() - q.x <= C.HORDE_SPREAD + 0.01 && front() - q.x >= -0.01);
});

test('somebody recruited on the way to a gap still makes it with a good jump', () => {
  for (const x of [380, 420, 460, 500]) {
    begin(20, { platforms: [plat(-2000, 2600), plat(600 + C.maxGap(300), 3000)] });
    runTo(x, 300, 1 / 60);
    emit('recruit', { x: front() + 15, y: S, look: 1, reason: 'stranded' });
    runTo(560, 300, 1 / 60);
    jump(0.4, 300); run(2, 300);
    assert.equal(state.crowdCount, 21, `recruited at ${x}`);
  }
});

test('one-way platforms: pass up through, land on top, badges on the tier above do not bite from below', () => {
  begin(5, { platforms: [plat(-2000, 9000), plat(500, 2000, 352)], obstacles: [thing('jeepney', 560, 352)] });
  run(2.5, 300);
  assert.equal(state.crowdCount, 5); assert.equal(state.obstacles[0].cleared, false);
  jump(0.4, 300); run(1, 300);
  assert.ok(state.runners.every((r) => r.y === 352));
});

test('reset is clean, also in the middle of a press and a disaster', () => {
  begin(30, { platforms: [] });
  emit('jump:press'); run(0.5, 300);
  resetRun(); state.platforms = [plat(-2000, 9000)]; state.obstacles = []; resetCrowd(); log.length = 0;
  assert.equal(state.runners.length, 1); assert.equal(state.crowdCount, 1); assert.equal(state.peakCrowd, 1);
  run(1, 300);
  assert.equal(log.length, 0);
  assert.equal(state.runners[0].y, S); assert.equal(state.runners[0].x, front());
  state.platforms = []; run(3, 300);
  assert.equal(of('crowd:empty').length, 1, 'and the next run can end too');
});

test('menu: one commuter runs, even with no level at all', () => {
  resetRun(); resetCrowd(); state.mode = 'MENU'; state.platforms = []; state.obstacles = [];
  run(5, C.MENU_SPEED);
  assert.equal(state.crowdCount, 1); assert.equal(state.runners[0].y, S);
});

test('drawing balances the context and never emits', () => {
  let depth = 0, drawn = 0;
  const base = { save() { depth++; }, restore() { depth--; }, drawImage() { drawn++; } };
  const ctx = new Proxy(base, { get: (o, k) => o[k] ?? (() => {}), set: () => true });
  const doc = globalThis.document;
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
  begin(10, { obstacles: [thing('barrier', 400), thing('bus', 700)] });
  for (const p of ['express', 'glide', null]) {
    state.power.type = p;
    if (p !== 'express') emit('jump:press');
    for (let i = 0; i < 40; i++) {
      step(300, 1 / 60);
      const n = log.length; drawn = 0; drawCrowd(ctx);
      assert.equal(depth, 0); assert.equal(log.length, n); assert.ok(drawn >= state.crowdCount);
    }
    emit('jump:release');
  }
  globalThis.document = doc;
});

test('48 commuters cost well under a millisecond per step', () => {
  const ps = [];
  for (let i = 0; i < 30; i++) ps.push(plat(i * 800 - 2000, 800, C.TIER_Y[i % 3]), plat(i * 800 - 2000, 800));
  begin(48, { platforms: ps });
  const t0 = performance.now(), N = 3000;
  for (let i = 0; i < N; i++) {
    if (i % 40 === 0) emit('jump:press');
    if (i % 40 === 12) emit('jump:release');
    if (state.scrollX > 15000) { const b = state.scrollX; state.scrollX = 0; resetCrowd(); for (let k = 0; k < 47; k++) emit('recruit', { x: 300 - k, y: S, look: k }); }
    step(400, 1 / 60);
  }
  const per = (performance.now() - t0) / N;
  console.log(`# 48 runners: ${per.toFixed(4)} ms per step`);
  assert.ok(per < 0.6, `${per} ms`);
});

test('a late press costs the front few, not the whole horde', () => {
  for (const [late, min, max] of [[0, 12, 12], [0.2, 8, 11], [0.3, 6, 11]]) {
    begin(12, { platforms: [plat(-2000, 4000), plat(2140, 9000)] });
    runTo(2000 + late * 300, 300, 1 / 60);
    jump(C.HOLD_MAX, 300); run(3, 300);
    assert.ok(state.crowdCount >= min && state.crowdCount <= max, `late ${late}: ${state.crowdCount} left`);
  }
});
