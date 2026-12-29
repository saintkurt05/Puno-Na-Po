// Whole-game runs: the real modules, no drawing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { state, emit, on } from '../src/state.js';
import { MODE } from '../src/config.js';
import * as game from '../src/game.js';
import * as crowd from '../src/crowd.js';
import * as level from '../src/level.js';
import * as entities from '../src/entities.js';
import * as world from '../src/world.js';
import { makeBot } from './bot.js';
world.initWorld(); level.initLevel(); crowd.initCrowd(); entities.initEntities();
game.initGame({ world, level, crowd, entities, ui: { updateUI() {} } });
let overs = 0; const cause = {};
on('run:over', () => { overs++; }); on('lost', (e) => { cause[e.reason] = (cause[e.reason] || 0) + 1; });
export function play(seed, opts, secs = 240) {
  level.seedLevel(seed); emit(state.mode === MODE.MENU ? 'request:start' : 'request:restart');
  let s = seed; const rand = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  entities.setEntitiesRand(rand);
  const bot = makeBot({ rand, ...opts }); const at = {};
  for (let i = 0; i < secs * 60 && state.mode === MODE.PLAYING; i++) {
    bot(1 / 60); game.step(1 / 60);
    if (i % 1200 === 0) at[i / 60] = state.crowdCount;
    assert.equal(state.crowdCount, state.runners.length);
  }
  emit('jump:release');
  return { t: Math.round(state.runTime), peak: state.peakCrowd, left: state.commutersLeftBehind, at };
}
test('nobody pressing: the run ends once, and restart is clean', () => {
  level.seedLevel(5); emit('request:start');
  for (let i = 0; i < 60 * 60 && state.mode === MODE.PLAYING; i++) game.step(1 / 60);
  assert.equal(state.mode, MODE.GAME_OVER); assert.equal(overs, 1); assert.equal(state.crowdCount, 0);
  emit('request:restart');
  assert.deepEqual([state.mode, state.crowdCount, state.peakCrowd, state.commutersLeftBehind, state.rushHourMinutes, state.scrollX, state.power.type], [MODE.PLAYING, 1, 1, 0, 0, 0, null]);
});
test('skill curve', () => {
  const rows = [];
  for (const [name, o] of [['good', { slip: 0 }], ['ok', { slip: 0.3 }], ['poor', { slip: 0.5 }]]) {
    const rs = []; for (let s = 1; s <= 12; s++) rs.push(play(s, o));
    const med = (f) => rs.map(f).sort((a, b) => a - b)[6];
    rows.push([name, med((r) => r.t), med((r) => r.peak), med((r) => r.left)]);
    console.log(name, 'median secs', rows.at(-1)[1], 'peak', rows.at(-1)[2], 'left', rows.at(-1)[3], JSON.stringify(rs.map((r) => r.t)), JSON.stringify(rs[0].at));
  }
  console.log(JSON.stringify(cause));
  const [good, ok, poor] = rows;
  assert.ok(good[1] >= 200, 'a good player lasts'); assert.ok(ok[1] >= 90 && ok[1] <= 200, 'ok ' + ok[1]); assert.ok(poor[1] >= 35 && poor[1] <= 110, 'poor ' + poor[1]);
});
