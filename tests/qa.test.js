// QA guards that cross module borders: import graph, event payloads, chunks played by the real horde, long runs, restarts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { state, on, emit, resetRun } from '../src/state.js';
import * as config from '../src/config.js';
import * as game from '../src/game.js';
import * as crowd from '../src/crowd.js';
import * as level from '../src/level.js';
import * as entities from '../src/entities.js';
import * as world from '../src/world.js';
import { makeBot } from './bot.js';

const { MODE, ANCHOR_X, STREET_Y, TIER_Y, HORDE_SPREAD, MAX_CROWD, POWERS, speedAt } = config;
const SRC = new URL('../src/', import.meta.url);
const read = (p) => readFileSync(new URL(p, SRC), 'utf8');
const files = readdirSync(SRC).filter((f) => f.endsWith('.js'));

// What each listener relies on: every one of these must be present and finite (or a real string) in every emit.
const SHAPE = {
  mode: { mode: 's', prev: 's' }, station: { index: 'n', name: 's', lap: 'n' }, spawn: { kind: 's', x: 'n', y: 'n' },
  land: { x: 'n', y: 'n' }, crowd: { count: 'n', delta: 'n' }, lost: { x: 'n', y: 'n', reason: 's' },
  smash: { type: 's', x: 'n', y: 'n', w: 'n', h: 'n', bonus: 'n' }, impact: { type: 's', x: 'n', y: 'n', need: 'n' },
  hazard: { type: 's', x: 'n', y: 'n' }, recruit: { x: 'n', y: 'n', look: 'n', reason: 's' }, box: { type: 's' },
  'power:start': { type: 's' }, 'power:end': { type: 's' }, popup: { text: 's', tone: 's', x: 'n', y: 'n' },
  'run:over': { minutes: 'n', peak: 'n', left: 'n', station: 's' },
};
const seen = {};
let overs = 0, empties = 0;
for (const type in SHAPE) on(type, (p) => {
  seen[type] = (seen[type] || 0) + 1;
  for (const k in SHAPE[type]) assert.ok(SHAPE[type][k] === 'n' ? Number.isFinite(p[k]) : typeof p[k] === 'string' && p[k], `${type}.${k} = ${p[k]}`);
});
on('run:over', () => { overs++; });
on('crowd:empty', () => { empties++; });

world.initWorld(); level.initLevel(); crowd.initCrowd(); entities.initEntities();
game.initGame({ world, level, crowd, entities, ui: { updateUI() {} } });

const lcg = (s) => () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
function begin(seed) { level.seedLevel(seed); entities.setEntitiesRand(lcg(seed + 77)); emit(state.mode === MODE.MENU ? 'request:start' : 'request:restart'); }
function dieQuietly() { emit('jump:release'); for (let i = 0; i < 60 * 200 && state.mode === MODE.PLAYING; i++) game.step(1 / 60); assert.equal(state.mode, MODE.GAME_OVER); }

test('imports: only shared modules, no cycles, every imported name exists, no DOM at import time', async () => {
  const shared = new Set(['config.js', 'state.js', 'sprites.js']), graph = {};
  for (const f of files) {
    graph[f] = [];
    for (const [, names, from] of read(f).matchAll(/import\s+([\s\S]*?)\s+from\s+'\.\/([\w.]+)'/g)) {
      graph[f].push(from);
      if (f !== 'main.js') assert.ok(shared.has(from), `${f} imports ${from}`);
      if (names[0] === '{') { const m = await import(new URL(from, SRC)); for (const n of names.slice(1, -1).split(',')) { const k = n.trim().split(/\s+as\s+/)[0]; if (k) assert.ok(k in m, `${f}: ${k} from ${from}`); } }
    }
  }
  const walk = (f, path) => { assert.ok(!path.includes(f), 'cycle ' + path + f); for (const g of graph[f]) walk(g, [...path, f]); };
  for (const f of files) walk(f, []);
  for (const f of files) if (f !== 'main.js') await import(new URL(f, SRC));
});

test('shipping files: no leftovers, no network, no long dashes, storage always guarded', () => {
  for (const [name, text] of [...files.map((f) => [f, read(f)]), ['index.html', read('../index.html')], ['styles.css', read('../styles.css')]]) {
    assert.doesNotMatch(text, /TODO|FIXME|XXX|lorem|placeholder|console\.log|debugger/i, name);
    assert.doesNotMatch(text.replaceAll('http://www.w3.org/2000/svg', ''), /https?:\/\/|\/\/cdn|@import|url\((?!data:)/, name);
    assert.doesNotMatch(text, /[\u2013\u2014]/, name + ' has a long dash');
    text.split('\n').forEach((line, i, all) => { if (/localStorage\./.test(line)) assert.match(all[i - 1] + line, /try \{/, name + ': ' + line.trim()); });
  }
});

test('every chunk can be run by the real horde without a loss: alone, 12 and 48 strong', () => {
  const stuck = [];
  let lost = 0; const off = on('lost', () => { lost++; });
  for (const c of level.CHUNKS) for (const speed of [300, 430, 560]) for (const n of [1, 12, 48]) for (let seed = 1; seed <= 3; seed++) {
    const k = level.buildChunk(c.id, speed, level.mulberry(seed * 101)), base = ANCHOR_X + 400;
    let ok = false;
    for (let r = 0; r < 12 && !ok; r++) {
      emit('jump:release'); resetRun(); level.resetLevel(); state.mode = MODE.PLAYING; crowd.resetCrowd();
      state.platforms.length = 0; state.obstacles.length = 0;
      const add = (x, w, tier) => state.platforms.push({ x, w, y: TIER_Y[tier], tier, kind: 'street', flooded: false, seed: 1 });
      add(-2000, 2000 + base, c.enter);
      for (const p of k.platforms) state.platforms.push({ ...p, x: p.x + base });
      add(base + k.length, 3000, c.exit);
      for (const o of k.obstacles) state.obstacles.push({ ...o, x: o.x + base, cleared: false, clearT: 0, clearDir: 1, hits: 0 });
      state.runners[0].y = state.runners[0].standY = TIER_Y[c.enter];
      for (let i = 1; i < n; i++) emit('recruit', { x: ANCHOR_X - i * HORDE_SPREAD / n, y: TIER_Y[c.enter], look: i, reason: 'stranded' });
      for (const q of state.runners) { q.safe = false; q.grounded = true; q.standY = q.y; }
      const bot = makeBot({ react: 0.03 + r * 0.025 }); lost = 0; state.speed = speed;
      while (!lost && state.scrollX + ANCHOR_X < base + k.length + HORDE_SPREAD + 60) { bot(1 / 60); state.scrollX += speed / 60; crowd.updateCrowd(1 / 60); }
      ok = lost === 0;
    }
    if (!ok) stuck.push(`${c.id}/${speed}/${n}/${seed}`);
  }
  off(); emit('jump:release'); state.mode = MODE.GAME_OVER;
  assert.deepEqual(stuck, []);
});

test('fifteen minutes: finite numbers, bounded lists, clock and camera agree', () => {
  for (const [seed, fps] of [[3, 60], [8, 30], [21, 120]]) {
    begin(seed);
    const dt = 1 / fps, bot = makeBot({ rand: lcg(seed), slip: 0.1 });
    let cam = 0, most = [0, 0], stations = 0; const off = on('station', () => { stations++; });
    for (let i = 0; i < 900 * fps; i++) {
      if (state.crowdCount < 16) emit('recruit', { x: state.scrollX + 260, y: STREET_Y, look: i % 12, reason: 'bonus' }); // keep it alive
      bot(dt); game.step(dt); cam += state.speed * dt;
      assert.equal(state.mode, MODE.PLAYING);
      for (const r of state.runners) if (!(Number.isFinite(r.x) && Number.isFinite(r.y) && Number.isFinite(r.vy) && r.x > state.scrollX - 80 && r.x < state.scrollX + ANCHOR_X + 200)) assert.fail(`runner at ${r.x - state.scrollX}, ${r.y} after ${state.runTime}`);
      most = [Math.max(most[0], state.platforms.length), Math.max(most[1], state.obstacles.length)];
    }
    off();
    assert.ok(Math.abs(cam - state.scrollX) < 1e-3 && Math.abs(state.runTime - 900) < 1e-3 && Math.abs(state.rushHourMinutes - 900) < 1e-3, `drift ${cam - state.scrollX}`);
    assert.ok(most[0] < 24 && most[1] < 16, 'lists ' + most); assert.ok(state.crowdCount <= MAX_CROWD); assert.equal(stations, Math.floor(900 / config.STATION_SECONDS));
    dieQuietly();
  }
});

test('twenty restarts: dying with a power on, with the button down, or restarted mid run, always starts clean', () => {
  const powers = [null, 'glide', 'express', 'surge'];
  for (let i = 0; i < 20; i++) {
    const o0 = overs, e0 = empties;
    begin(i + 1);
    assert.deepEqual([state.mode, state.runTime, state.speed, state.scrollX, state.crowdCount, state.runners.length, state.peakCrowd, state.commutersLeftBehind, state.rushHourMinutes, state.stationIndex, state.lap, state.power.type, state.power.time, state.power.duration, state.obstacles.length],
      [MODE.PLAYING, 0, config.SPEED_START, 0, 1, 1, 1, 0, 0, 0, 0, null, 0, 0, 0]);
    for (let k = 0; k < 90; k++) { game.step(1 / 60); assert.equal(state.runners[0].y, STREET_Y, 'a held button does not leak into the next run'); }
    const p = powers[i % 4];
    if (p && p !== 'surge') { state.power.type = p; state.power.time = state.power.duration = POWERS[p].duration; }
    if (i % 2) emit('jump:press');
    if (i % 5 === 4) { emit('request:pause'); const t = state.runTime; for (let k = 0; k < 60; k++) game.step(1 / 60); assert.equal(state.runTime, t); continue; } // restarted from the pause board
    if (i % 3 === 0) { emit('request:pause'); emit('request:resume'); }
    for (let k = 0; k < 60 * 200 && state.mode === MODE.PLAYING; k++) game.step(1 / 60);
    assert.equal(state.mode, MODE.GAME_OVER); assert.equal(state.crowdCount, 0);
    for (let k = 0; k < 60; k++) game.step(1 / 60);
    assert.deepEqual([overs - o0, empties - e0], [1, 1]);
  }
  begin(1); dieQuietly();
});

test('every event with listeners was seen carrying what they read', () => { for (const t in SHAPE) assert.ok(seen[t] > 0, t + ' never fired'); });

test('a new resolution repaints: the sprite cache warms again, and the slow-phone switch never leaves a wiped canvas', async () => {
  const { setSpriteRes, warmSprites, LOOK_COUNT } = await import('../src/sprites.js');
  const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => {}) }), had = globalThis.document;
  let made = 0; globalThis.document = { createElement: () => { made++; return { getContext: () => ctx }; } };
  try {
    setSpriteRes(1); warmSprites(0); assert.equal(warmSprites(999), true); const all = made; assert.ok(all >= LOOK_COUNT * 15);
    setSpriteRes(1); assert.equal(warmSprites(0), true, 'same sharpness keeps the cache');
    setSpriteRes(2); assert.equal(warmSprites(0), false); warmSprites(999); assert.equal(made, all * 2);
  } finally { globalThis.document = had; }
  assert.match(read('game.js'), /dprCap = 1\.25; resize\(\);[^\n]*render\(\);/);
});
