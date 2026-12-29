import test from 'node:test';
import assert from 'node:assert/strict';
import { ANCHOR_X, BOX_LIFT, MAX_CROWD, MODE, POWERS, STREET_Y } from '../src/config.js';
import { state, on, emit, resetRun } from '../src/state.js';
import * as E from '../src/entities.js';

const DT = 1 / 60;
const log = [];
for (const t of ['recruit', 'box', 'power:start', 'power:end', 'popup']) on(t, (p) => log.push({ t, ...p }));
const got = (t) => log.filter((e) => e.t === t);
E.initEntities(); E.initEntities(); // a second init must not double-subscribe

function begin(rolls) {
  resetRun(); state.mode = MODE.PLAYING; state.speed = 300; state.scrollX = 0;
  state.runners.length = 0; state.runners.push({ x: ANCHOR_X, y: STREET_Y });
  let i = 0; E.setEntitiesRand(rolls ? () => rolls[i++ % rolls.length] : undefined);
  E.resetEntities(); log.length = 0; state.runTime = 1;
}
function run(s, speed = 300) {
  for (let i = Math.round(s / DT); i > 0; i--) {
    state.speed = speed; state.scrollX += speed * DT; state.runTime += DT;
    for (const r of state.runners) r.x += speed * DT;
    E.updateEntities(DT);
  }
}
const spawn = (kind, x, y = STREET_Y) => emit('spawn', { kind, x, y });
const box = () => { spawn('box', state.scrollX + ANCHOR_X); state.runners[0].y = STREET_Y - 60; run(DT); state.runners[0].y = STREET_Y; };

test('a touched commuter is recruited once and is not a miss', () => {
  begin(); spawn('recruit', 500); run(3);
  assert.equal(got('recruit').length, 1);
  assert.equal(got('recruit')[0].reason, 'stranded');
  assert.equal(got('popup').filter((p) => p.text === '+1').length, 1);
  assert.equal(state.commutersLeftBehind, 0);
});
test('a commuter on another tier is missed exactly once', () => {
  begin(); spawn('recruit', 500, STREET_Y - 100); run(4);
  assert.equal(got('recruit').length, 0); assert.equal(state.commutersLeftBehind, 1);
});
test('the spawn payload may be one reused object', () => {
  begin(); const p = { kind: 'recruit', x: 500, y: STREET_Y }; emit('spawn', p); p.x = 700; emit('spawn', p); p.x = -999; run(3);
  assert.equal(got('recruit').length, 2);
});
test('nothing tunnels at express speed and 30 fps', () => {
  begin(); for (let i = 0; i < 20; i++) spawn('recruit', 600 + i * 133);
  for (let i = 0; i < 120; i++) { state.scrollX += 30; state.runners[0].x += 30; E.updateEntities(1 / 30); }
  assert.equal(got('recruit').length, 20);
});
test('box needs a hop, and never repeats a power', () => {
  begin(); spawn('box', 500); run(3); assert.equal(got('box').length, 0, 'walking under it does nothing');
  assert.equal(state.commutersLeftBehind, 0, 'a missed box is not a commuter');
  let last = null; const seen = new Set();
  for (let i = 0; i < 60; i++) { log.length = 0; box(); const b = got('box'); assert.equal(b.length, 1); assert.notEqual(b[0].type, last); last = b[0].type; seen.add(last); }
  assert.equal(seen.size, 3);
});
test('timed power: start, tick, one end', () => {
  begin([0]); box(); // roll 0 = first type
  assert.equal(state.power.type, 'glide'); assert.equal(state.power.duration, POWERS.glide.duration);
  run(POWERS.glide.duration - 0.2); assert.equal(state.power.type, 'glide'); assert.ok(state.power.time > 0 && state.power.time < 0.4);
  run(0.4); assert.equal(state.power.type, null); assert.equal(got('power:end').length, 1); assert.equal(got('power:end')[0].type, 'glide');
});
test('a new box ends the active power first', () => {
  begin([0]); box(); log.length = 0; box();
  assert.deepEqual(log.filter((e) => e.t !== 'popup' && e.t !== 'recruit').map((e) => `${e.t} ${e.type}`), ['box express', 'power:end glide', 'power:start express']);
  assert.equal(state.power.type, 'express');
});
test('surge is instant and streams its recruits', () => {
  begin([0.99]); box();
  assert.equal(got('box')[0].type, 'surge'); assert.equal(state.power.type, null); assert.equal(got('power:end').length, 1);
  assert.equal(got('recruit').length, 0); run(0.3); const some = got('recruit').length; assert.ok(some > 0 && some < POWERS.surge.recruits);
  run(1); assert.equal(got('recruit').length, POWERS.surge.recruits); assert.ok(got('recruit').every((r) => r.reason === 'surge'));
});
test('smash bonus recruits', () => {
  begin(); emit('smash', { type: 'bus', x: 300, y: STREET_Y, w: 250, h: 116, bonus: 4 }); run(0.5);
  assert.equal(got('recruit').length, 4); assert.ok(got('recruit').every((r) => r.reason === 'bonus'));
});
test('a full horde still clears the platform, without a false +1', () => {
  begin(); state.crowdCount = MAX_CROWD; spawn('recruit', 500); run(3);
  assert.equal(got('recruit').length, 1); assert.equal(state.commutersLeftBehind, 0); assert.equal(got('popup').filter((p) => p.text === '+1').length, 0);
});
test('reset clears the old run but keeps what the level laid out for the new one', () => {
  begin([0]); spawn('recruit', 500); spawn('recruit', 900); emit('smash', { type: 'bus', x: 300, y: STREET_Y, w: 250, h: 116, bonus: 4 }); box();
  resetRun(); state.runners[0].x = ANCHOR_X; spawn('recruit', 600); log.length = 0; E.resetEntities();
  assert.equal(state.power.type, null); state.runTime = 1; run(4); assert.equal(got('recruit').length, 1);
  assert.equal(got('box').length + got('power:end').length, 0); assert.equal(state.commutersLeftBehind, 0);
});
test('flooding every pool is safe', () => {
  begin(); for (let i = 0; i < 300; i++) { spawn('recruit', 400 + i); spawn('box', 400 + i); emit('popup', { text: `T${i}`, tone: 'bad', x: 300, y: 200 }); emit('smash', { type: 'bus', x: 300, y: 452, w: 250, h: 116, bonus: 4 }); }
  run(5);
});
