import test from 'node:test';
import assert from 'node:assert/strict';
import { state, on, emit } from '../src/state.js';
import { initInput } from '../src/input.js';

globalThis.window = new EventTarget();
globalThis.document = Object.assign(new EventTarget(), { hidden: false });
const stage = Object.assign(new EventTarget(), { style: {}, closest: () => null });
const button = { closest: () => button };
initInput(stage);

const log = [];
for (const t of ['jump:press', 'jump:release', 'confirm', 'key:pause', 'key:mute']) on(t, () => log.push(t));
function fire(where, type, props = {}) {
  const e = new Event(type, { cancelable: true });
  for (const k in props) Object.defineProperty(e, k, { value: props[k] });
  where.dispatchEvent(e);
  return e;
}
const downAt = (id, p = {}) => fire(stage, 'pointerdown', { pointerId: id, pointerType: 'touch', button: 0, ...p });
const upAt = (id, type = 'pointerup') => fire(window, type, { pointerId: id, pointerType: 'touch' });
const key = (code, p = {}) => fire(window, 'keydown', { code, repeat: false, ...p });
const keyUp = (code) => fire(window, 'keyup', { code });
function mode(m) { const prev = state.mode; state.mode = m; emit('mode', { mode: m, prev }); }
function fresh(m = 'PLAYING') { state.portrait = false; mode(m); log.length = 0; }
const P = 'jump:press', R = 'jump:release';

test('touch press and release', () => {
  fresh();
  assert.ok(downAt(1).defaultPrevented); assert.deepEqual(log, [P]);
  upAt(1); assert.deepEqual(log, [P, R]);
  upAt(1); assert.equal(log.length, 2);
});
test('a second finger re-presses and takes over; the first lifting is ignored', () => {
  fresh(); downAt(1); downAt(2); assert.deepEqual(log, [P, R, P]);
  upAt(1); assert.equal(log.length, 3);
  upAt(2); assert.deepEqual(log, [P, R, P, R]);
});
test('ignored: UI, right button, menu, portrait', () => {
  fresh(); assert.ok(!downAt(1, { target: button }).defaultPrevented);
  downAt(1, { pointerType: 'mouse', button: 2 });
  state.portrait = true; downAt(1); key('Space');
  fresh('MENU'); assert.ok(!downAt(1).defaultPrevented);
  assert.deepEqual(log, []);
});
test('always released: cancel, blur, hidden, mode change, mouse let go outside', () => {
  const ways = [() => upAt(1, 'pointercancel'), () => fire(window, 'blur'), () => mode('PAUSED'),
    () => { document.hidden = true; fire(document, 'visibilitychange'); document.hidden = false; }];
  for (const w of ways) { fresh(); downAt(1); w(); assert.deepEqual(log, [P, R]); upAt(1); assert.equal(log.length, 2); }
  fresh(); downAt(1, { pointerType: 'mouse' });
  fire(window, 'pointermove', { pointerId: 1, pointerType: 'mouse', buttons: 1 }); assert.equal(log.length, 1);
  fire(window, 'pointermove', { pointerId: 1, pointerType: 'mouse', buttons: 0 }); assert.deepEqual(log, [P, R]);
});
test('jump keys, repeat ignored, page never scrolls', () => {
  for (const k of ['Space', 'ArrowUp', 'KeyW']) {
    fresh();
    assert.ok(key(k).defaultPrevented);
    assert.ok(key(k, { repeat: true }).defaultPrevented);
    assert.deepEqual(log, [P]);
    keyUp(k); assert.deepEqual(log, [P, R]);
  }
});
test('confirm only out of play, not from a held key and not on top of a focused button', () => {
  fresh('GAME_OVER');
  assert.ok(key('Space', { repeat: true }).defaultPrevented); assert.deepEqual(log, []);
  key('Enter', { target: button }); assert.deepEqual(log, []);
  key('Enter'); key('Space'); assert.deepEqual(log, ['confirm', 'confirm']);
  fresh(); key('Enter'); assert.deepEqual(log, []);
});
test('pause and mute keys, but not browser shortcuts', () => {
  fresh(); key('KeyP'); key('Escape'); key('KeyM'); key('KeyM', { metaKey: true }); key('KeyP', { repeat: true });
  assert.deepEqual(log, ['key:pause', 'key:pause', 'key:mute']);
});
test('touch scrolling and the context menu are blocked in play', () => {
  fresh();
  assert.ok(fire(stage, 'touchmove').defaultPrevented);
  assert.ok(fire(stage, 'contextmenu').defaultPrevented);
  assert.ok(!fire(stage, 'touchstart', { target: button }).defaultPrevented);
});
