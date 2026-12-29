import test from 'node:test';
import assert from 'node:assert/strict';
import { MODE } from '../src/config.js';
import { state, emit } from '../src/state.js';

// ---- a small fake Web Audio ----
let ac = null; const live = new Set();
class Param { constructor() { this.value = 0; this.log = []; }
  put(k, v, t) { if (!Number.isFinite(v) || !Number.isFinite(t)) throw new Error('non-finite'); if (k === 'exp' && v <= 0) throw new RangeError('exp to 0'); this.log.push({ k, v, t }); return this; }
  setValueAtTime(v, t) { this.value = v; return this.put('set', v, t); }
  linearRampToValueAtTime(v, t) { return this.put('lin', v, t); }
  exponentialRampToValueAtTime(v, t) { return this.put('exp', v, t); }
  cancelScheduledValues() { return this; } }
class Node { constructor(kind) { this.kind = kind; this.out = []; for (const p of ['gain', 'frequency', 'Q', 'threshold', 'knee', 'ratio', 'attack', 'release']) this[p] = new Param(); }
  connect(n) { this.out.push(n); return n; } disconnect() { this.out.length = 0; }
  start(t = 0) { this.t0 = t; live.add(this); } stop(t = ac.currentTime) { this.t1 = t; if (t <= ac.currentTime) live.delete(this); } }
class FakeAC { constructor() { ac = this; this.state = 'suspended'; this.currentTime = 0; this.sampleRate = 8000; this.destination = new Node('out'); this.gains = []; this.resumes = 0; }
  createGain() { const n = new Node('gain'); this.gains.push(n); return n; }
  createOscillator() { return new Node('osc'); } createBiquadFilter() { return new Node('filter'); }
  createBufferSource() { return new Node('buffer'); } createDynamicsCompressor() { return new Node('comp'); }
  createBuffer(ch, n) { const d = Array.from({ length: ch }, () => new Float32Array(n)); return { getChannelData: (c) => d[c] }; }
  resume() { this.resumes++; this.state = 'running'; return Promise.resolve(); } suspend() { this.state = 'suspended'; return Promise.resolve(); }
  advance(s) { if (this.state !== 'running') return; this.currentTime += s; for (const n of [...live]) if (n.t1 !== undefined && n.t1 <= this.currentTime) { live.delete(n); n.onended?.(); } } }

const heard = {}, store = new Map([['mrt2rush.muted', '1']]);
const listen = (type, fn) => (heard[type] ??= []).push(fn);
const fire = (type) => (heard[type] || []).forEach((f) => f({}));
let ticks = [];
globalThis.window = { addEventListener: listen };
globalThis.document = { hidden: false, addEventListener: listen };
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) } });
globalThis.setInterval = (fn) => { ticks.push(fn); return fn; };
globalThis.clearInterval = (fn) => { ticks = ticks.filter((f) => f !== fn); };

const A = await import('../src/audio.js');
const mode = (m) => { const prev = state.mode; state.mode = m; emit('mode', { mode: m, prev }); };
const play = (s) => { for (let t = 0; t < s; t += 0.05) { ac.advance(0.05); ticks.forEach((f) => f()); } };
const SFX = [['jump'], ['land', { x: 0, y: 0, flooded: true }], ['land', { flooded: false }], ['recruit', { reason: 'bonus' }], ['box', { type: 'glide' }],
  ...['glide', 'express', 'surge'].flatMap((type) => [['power:start', { type }], ['power:end', { type }]]), ['traindoor:near'], ['smash', { type: 'bus' }], ['impact', { type: 'bus' }],
  ...['cable', 'manhole', 'barrier'].map((type) => ['hazard', { type }]), ['lost', { reason: 'fall' }], ['lost', { reason: 'impact' }], ['station', { index: 1, name: 'Legarda', lap: 0 }]];

test('init restores mute; no Web Audio means silence, not errors', () => {
  A.initAudio(); assert.equal(state.settings.muted, true); assert.equal(ac, null);
  for (const [t, p] of SFX) emit(t, p);
  assert.equal(A.audioStats().errors, 0);
});
test('first gesture builds and resumes; mute applies and persists', () => {
  window.AudioContext = FakeAC; fire('pointerdown');
  assert.equal(ac.state, 'running'); assert.equal(ac.gains[0].gain.value, 0, 'starts muted');
  mode(MODE.PLAYING); emit('run:start'); emit('jump'); assert.equal(A.audioStats().voices, 0, 'muted plays nothing');
  emit('setting:mute', false); assert.equal(store.get('mrt2rush.muted'), '0'); assert.equal(state.settings.muted, false);
  assert.ok(ac.gains[0].gain.log.at(-1).v > 0.5);
});
test('every sound runs and cleans up', () => {
  for (const [t, p] of SFX) { const before = A.audioStats().voices; emit(t, p); if (t !== 'power:end') assert.ok(A.audioStats().voices > before, `${t} is audible`); for (let i = 0; i < 40; i++) ac.advance(0.05); assert.equal(A.audioStats().voices, 0, t); }
  assert.equal(A.audioStats().errors, 0);
});
test('ten noisy minutes stay bounded', () => {
  let top = 0; state.speed = 560;
  for (let i = 0; i < 6000; i++) { for (const [t, p] of SFX) emit(t, p); play(0.1); top = Math.max(top, live.size, A.audioStats().voices); }
  assert.ok(top <= 36, `peak ${top}`); assert.equal(A.audioStats().errors, 0);
});
test('pause and hide suspend, return resumes, interruption recovers on a tap', () => {
  mode(MODE.PAUSED); assert.equal(ac.state, 'suspended'); assert.equal(ticks.length, 0);
  fire('pointerdown'); assert.equal(ac.state, 'suspended', 'taps on the pause menu stay quiet');
  mode(MODE.PLAYING); assert.equal(ac.state, 'running'); assert.equal(ticks.length, 1);
  document.hidden = true; fire('visibilitychange'); assert.equal(ac.state, 'suspended');
  document.hidden = false; fire('visibilitychange'); assert.equal(ac.state, 'running');
  ac.state = 'interrupted'; fire('touchend'); assert.equal(ac.state, 'running');
});
test('game over: cut first, a beat, then the chord; restart silences it', () => {
  play(1); assert.ok(A.audioStats().voices > 0);
  const now = ac.currentTime, n = ac.gains.length, world = ac.gains[1];
  mode(MODE.GAME_OVER); emit('run:over', {});
  assert.deepEqual(world.gain.log.at(-1), { k: 'set', v: 0, t: now }); assert.equal(A.audioStats().voices, 0); assert.equal(ticks.length, 0);
  assert.equal(A.audioStats().tails, 8);
  const starts = ac.gains.slice(n).map((g) => g.gain.log[0].t); assert.ok(Math.min(...starts) >= now + 1);
  emit('jump'); emit('smash', { type: 'bus' }); assert.equal(A.audioStats().voices, 0, 'nothing else after the cut');
  play(2); mode(MODE.PLAYING); emit('run:start'); assert.equal(A.audioStats().tails, 0); assert.equal(world.gain.value, 1);
  mode(MODE.GAME_OVER); play(12); assert.equal(A.audioStats().tails, 0, 'tail ends by itself'); assert.equal(A.audioStats().errors, 0);
});
test('storage that throws is survived', () => {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('denied'); } });
  emit('setting:mute', true); assert.equal(state.settings.muted, true); assert.equal(A.audioStats().errors, 0);
});
