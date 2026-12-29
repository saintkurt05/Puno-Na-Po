import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { state, on, emit } from '../src/state.js';
import { MODE } from '../src/config.js';
import { initGame, step } from '../src/game.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
const LINE = "Filipinos don't deserve this. We deserve better public transportation.";

// ---- tiny fake DOM, built from the ids that really exist in index.html ----
class Target {
  constructor() { this.h = {}; }
  addEventListener(t, f) { (this.h[t] ||= []).push(f); }
  fire(t, e = {}) { for (const f of this.h[t] || []) f({ preventDefault() {}, target: this, ...e }); }
}
class Node extends Target {
  constructor(id) { super(); this.id = id; this.attrs = {}; this.hidden = false; this.textContent = ''; this.style = { setProperty() {} }; }
  setAttribute(k, v) { this.attrs[k] = v; }
  focus() { doc.activeElement = this; }
  blur() { doc.activeElement = null; }
  closest(sel) { return this.id.startsWith('btn') && (!sel.startsWith('#') || sel === '#' + this.id) ? this : null; }
}
const nodes = new Map([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => [m[1], new Node(m[1])]));
const $ = (id) => nodes.get(id);
const doc = new Target();
Object.assign(doc, { activeElement: null, hidden: false, documentElement: {}, getElementById: (id) => $(id) || null });
const win = new Target();
win.innerWidth = 844; win.innerHeight = 390;
globalThis.document = doc; globalThis.window = win;

const { initUI, updateUI, checkPortrait, HEADLINE, RESTART_LOCK } = await import('../src/ui.js');
const stub = new Proxy({}, { get: () => () => {} });
on('setting:mute', (m) => { state.settings.muted = m; });
initUI();
initGame({ level: stub, crowd: stub, entities: stub, world: stub, ui: stub }, null);

const run = (s) => { for (let t = 0; t < s; t += 1 / 60) { step(1 / 60); updateUI(1 / 60); } };
const turn = (w, h) => { win.innerWidth = w; win.innerHeight = h; win.fire('resize'); };
const click = (id, detail = 1) => { $(id).fire('pointerdown'); $(id).fire('click', { detail }); };
const key = () => { win.fire('keydown', { repeat: false }); emit('confirm'); };
const playing = () => {
  if (state.mode === MODE.MENU) $('stage').fire('pointerup', { pointerType: 'mouse' });
  else { if (state.mode === MODE.PLAYING) emit('crowd:empty'); if (state.mode === MODE.PAUSED) emit('request:restart'); else { run(1.1); click('btn-again'); } }
  assert.equal(state.mode, MODE.PLAYING);
};

test('markup: exact lines, ids, viewport, no long dashes, no zoom', () => {
  const h = html.match(/<h2 id="headline">(.*?)<\/h2>/s)[1].replace(/<[^>]+>/g, '');
  assert.equal(h, LINE);
  assert.equal(HEADLINE, LINE);
  assert.match(html, /<p>Rotate your phone to Landscape<\/p>/);
  assert.match(html, /viewport-fit=cover/);
  assert.match(html, /<title>Puno Na Po<\/title>/);
  assert.match(html, /<noscript>/);
  for (const id of ['stage', 'game', 'menu', 'hud', 'pause', 'over', 'rotate', 'btn-again']) assert.ok($(id), id);
  assert.equal(nodes.size, [...html.matchAll(/\sid="/g)].length, 'duplicate id');
  assert.doesNotMatch(html, /[\u2013\u2014]/);
  assert.match(css, /100dvw/); assert.match(css, /safe-area-inset-left/); assert.match(css, /touch-action: none/);
});

test('tap starts; HUD follows state; mute toggles', () => {
  playing();
  state.crowdCount = 9; state.rushHourMinutes = 12.4;
  Object.assign(state.power, { type: 'glide', time: 5, duration: 10 });
  updateUI(0);
  assert.equal($('crowd-num').textContent, 9);
  assert.equal($('hud-minutes').attrs['aria-label'], 'Rush hour 12 minutes');
  assert.equal($('power-label').textContent, 'UMBRELLA GLIDE');
  assert.equal($('power-fill').style.transform, 'scaleX(0.5)');
  state.power.type = null; updateUI(0);
  assert.equal($('hud-power').hidden, true);
  emit('key:mute'); updateUI(0);
  assert.equal(state.settings.muted, true);
  assert.equal($('btn-mute').attrs['aria-pressed'], 'true');
  emit('key:mute');
});

test('guard pauses a live run and resumes it after the count', () => {
  playing();
  turn(390, 844);
  assert.equal(state.mode, MODE.PAUSED);
  assert.equal(state.portrait, true);
  assert.equal($('rotate').hidden, false);
  assert.equal($('pause').hidden, true);
  key(); emit('key:pause'); run(3);
  assert.equal(state.mode, MODE.PAUSED);
  turn(844, 390);
  assert.equal($('rotate').hidden, true);
  assert.equal($('count').hidden, false);
  run(1); assert.equal(state.mode, MODE.PAUSED);
  run(1); assert.equal(state.mode, MODE.PLAYING);
  assert.equal($('count').hidden, true);
});

test('guard never resumes a run the player paused', () => {
  playing();
  click('btn-pause');
  assert.equal($('pause').hidden, false);
  turn(390, 844); turn(844, 390); run(4);
  assert.equal(state.mode, MODE.PAUSED);
  assert.equal($('pause').hidden, false);
});

test('rotating mid count still brings the run back; pausing mid count does not', () => {
  playing();
  emit('key:pause'); click('btn-resume'); run(0.5);
  turn(390, 844); turn(844, 390); run(2);
  assert.equal(state.mode, MODE.PLAYING);
  emit('key:pause'); click('btn-resume'); run(0.5); emit('key:pause'); run(3);
  assert.equal(state.mode, MODE.PAUSED);
  assert.equal($('pause').hidden, false);
});

test('Enter on a focused button acts once, on that button', () => {
  playing();
  emit('key:pause');
  $('btn-pause-mute').focus();
  const was = state.settings.muted;
  key(); $('btn-pause-mute').fire('click', { detail: 0 });
  assert.equal(state.settings.muted, !was);
  assert.equal($('count').hidden, true);
});

test('ending: silent beat, restart lock, only the button or a fresh key restarts', () => {
  playing();
  state.peakCrowd = 23; state.commutersLeftBehind = 31; state.rushHourMinutes = 128.7;
  emit('crowd:empty');
  assert.equal(state.mode, MODE.GAME_OVER);
  assert.equal($('over').hidden, false);
  assert.equal($('live').textContent, '');
  assert.equal($('btn-again').disabled, true);
  run(RESTART_LOCK - 0.2);
  assert.equal($('live').textContent, LINE);
  key(); click('btn-again');
  assert.equal(state.mode, MODE.GAME_OVER);
  $('btn-again').fire('pointerdown'); // pressed too early, lifted after the lock
  run(0.4);
  $('btn-again').fire('click', { detail: 1 });
  assert.equal(state.mode, MODE.GAME_OVER);
  $('stage').fire('pointerup', { pointerType: 'touch' });
  $('over').fire('click', { detail: 1 });
  assert.equal(state.mode, MODE.GAME_OVER);
  assert.deepEqual(['stat-peak', 'stat-left', 'stat-minutes', 'stat-best'].map((i) => $(i).textContent), [23, 31, 128, 128]);
  win.fire('keydown', { repeat: true }); emit('confirm'); // Space still held from the last jump
  assert.equal(state.mode, MODE.GAME_OVER);
  key();
  assert.equal(state.mode, MODE.PLAYING);
  assert.equal($('over').hidden, true);
  assert.equal(state.rushHourMinutes, 0);
});

test('portrait blocks restarting from the ending', () => {
  checkPortrait();
  emit('crowd:empty'); run(1.2);
  turn(390, 844); key();
  assert.equal(state.mode, MODE.GAME_OVER);
  turn(844, 390); key();
  assert.equal(state.mode, MODE.PLAYING);
});

test('pause and mute answer a second finger, once per tap', () => {
  if (state.mode === MODE.GAME_OVER) { run(1.1); emit('request:restart'); } else if (state.mode === MODE.MENU) emit('request:start'); else if (state.mode === MODE.PAUSED) emit('request:restart');
  assert.equal(state.mode, MODE.PLAYING);
  $('btn-pause').fire('pointerdown', { pointerType: 'touch', timeStamp: 5000 }); // no click follows a second finger
  assert.equal(state.mode, MODE.PAUSED);
  let mutes = 0; const off = on('setting:mute', () => mutes++);
  $('btn-mute').fire('pointerdown', { pointerType: 'touch', timeStamp: 9000 }); $('btn-mute').fire('click', { detail: 1, timeStamp: 9080 });
  assert.equal(mutes, 1);
  $('btn-mute').fire('click', { detail: 1, timeStamp: 20000 }); // mouse
  assert.equal(mutes, 2); off();
});
