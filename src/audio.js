// MRT-2 Rush: every sound is synthesized here with Web Audio. Driven only by events; does nothing if audio is unavailable.
import { MODE, SPEED_MAX, SPEED_START } from './config.js';
import { state, on } from './state.js';

const KEY = 'mrt2rush.muted';
const MAX_VOICES = 30, MUSIC_ROOM = 10; // music stops short of the cap so play sounds always fit
const SILENCE = 0.0001;
const RAIN_PLAY = 0.085, RAIN_MENU = 0.05;

let ac = null, dead = false, inited = false, asked = '', primed = false;
let master = null, world = null, sfx = null, music = null, rain = null, tail = null, noiseBuf = null;
const voices = []; // everything on the world bus
const tails = [];  // the ending chord
const lastAt = Object.create(null);
let chain = 0, errors = 0;

// ---- context ----
function hidden() { return typeof document !== 'undefined' && !!document.hidden; }
function wanted() { return !hidden() && state.mode !== MODE.PAUSED; }
function sync() {
  if (!ac) return;
  const want = wanted() ? 'run' : 'stop';
  // `asked` matters: a resume must be sent even while an earlier suspend is still pending. iOS also reports 'interrupted'.
  if (want === asked && (want === 'stop' || ac.state === 'running')) return;
  asked = want;
  try { const p = want === 'run' ? ac.resume() : ac.suspend(); if (p && p.catch) p.catch(() => {}); } catch { /* next gesture tries again */ }
  pulse();
}
function gesture() {
  try {
    if (!ac && !dead) build();
    if (!ac) return;
    if (!primed && wanted()) { // older iOS only unlocks after something was started inside a touch
      primed = true;
      const s = ac.createBufferSource();
      s.buffer = ac.createBuffer(1, 1, 22050); s.connect(ac.destination); s.start(0);
    }
    if (ac.state !== 'running') asked = '';
    sync();
  } catch { errors++; }
}
function build() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) { dead = true; return; }
  try {
    // Ambient: respects the ringer switch and lets the player's own music keep going.
    if (typeof navigator !== 'undefined' && navigator.audioSession) navigator.audioSession.type = 'ambient';
  } catch { /* optional */ }
  try {
    ac = new AC();
    master = gainNode(state.settings.muted ? 0 : 0.9);
    const comp = ac.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 14; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.18;
    comp.connect(master); master.connect(ac.destination);
    world = gainNode(1); world.connect(comp);
    sfx = gainNode(0.9); sfx.connect(world);
    music = gainNode(0.55); music.connect(world);
    rain = gainNode(0); rain.connect(world);
    tail = gainNode(0.4); tail.connect(comp);
    noiseBuf = makeNoise();
    startRain();
    applyMode();
  } catch { ac = null; dead = true; errors++; }
}
function gainNode(v) { const g = ac.createGain(); g.gain.value = v; return g; }

// ---- rain: one looping bed that lives as long as the context ----
function makeNoise() {
  const b = ac.createBuffer(1, ac.sampleRate, ac.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}
function makeRain() {
  const rate = ac.sampleRate, n = Math.floor(rate * 3), fade = Math.floor(rate * 0.25);
  const buf = ac.createBuffer(2, n, rate), tmp = new Float32Array(n + fade);
  for (let ch = 0; ch < 2; ch++) {
    let low = 0, drop = 0, tone = 0, ph = 0;
    for (let i = 0; i < tmp.length; i++) {
      const w = Math.random() * 2 - 1;
      low += (w - low) * 0.12;
      if (Math.random() < 26 / rate) { drop = 0.25 + Math.random() * 0.5; tone = (900 + Math.random() * 2600) * 6.283 / rate; ph = 0; }
      drop *= 0.9965; ph += tone;
      tmp[i] = low * 1.3 + w * 0.16 + Math.sin(ph) * drop * 0.28;
    }
    const d = buf.getChannelData(ch);
    for (let i = 0; i < n; i++) d[i] = i < fade ? tmp[i] * (i / fade) + tmp[n + i] * (1 - i / fade) : tmp[i]; // seamless loop
  }
  return buf;
}
function startRain() {
  const src = ac.createBufferSource(), hp = ac.createBiquadFilter(), lp = ac.createBiquadFilter(), swell = gainNode(0.8);
  src.buffer = makeRain(); src.loop = true;
  hp.type = 'highpass'; hp.frequency.value = 260;
  lp.type = 'lowpass'; lp.frequency.value = 3600; lp.Q.value = 0.3;
  src.connect(hp); hp.connect(lp); lp.connect(swell); swell.connect(rain);
  lfo(0.07, 1300, lp.frequency); lfo(0.113, 0.18, swell.gain);
  src.start();
}
function lfo(hz, depth, param) {
  const o = ac.createOscillator(), g = gainNode(depth);
  o.frequency.value = hz; o.connect(g); g.connect(param); o.start();
}
function glideTo(param, v, seconds) {
  const t = ac.currentTime;
  param.cancelScheduledValues(t); param.setValueAtTime(param.value, t); param.linearRampToValueAtTime(v, t + seconds);
}

// ---- voices ----
/** Registers a source for limiting and clean-up. Returns false when there is no room. */
function room(prio) {
  if (voices.length < (prio ? MAX_VOICES : MAX_VOICES - MUSIC_ROOM)) return true;
  if (prio < 2) return false;
  kill(voices[0], voices); // important sounds push out the oldest
  return true;
}
function kill(v, list) {
  const i = list.indexOf(v);
  if (i < 0) return;
  list.splice(i, 1);
  v.src.onended = null;
  try { v.src.stop(); } catch { /* already stopped */ }
  drop(v);
}
function drop(v) { v.src.disconnect(); if (v.filter) v.filter.disconnect(); v.gain.disconnect(); }
function launch(src, filter, bus, at, attack, dur, peak, list) {
  const g = gainNode(0), v = { src, filter, gain: g };
  src.connect(filter || g);
  if (filter) filter.connect(g);
  g.connect(bus);
  g.gain.setValueAtTime(SILENCE, at);
  g.gain.linearRampToValueAtTime(peak, at + attack);
  g.gain.exponentialRampToValueAtTime(SILENCE, at + dur);
  list.push(v);
  src.onended = () => { const i = list.indexOf(v); if (i >= 0) list.splice(i, 1); drop(v); };
  src.stop(at + dur + 0.03);
  return v;
}
function sweep(param, f0, f1, at, dur) {
  param.setValueAtTime(f0, at);
  if (f1 !== f0) param.exponentialRampToValueAtTime(f1, at + dur);
}
function tone(type, f0, f1, at, attack, dur, peak, prio = 1, bus = sfx) {
  if (!room(prio)) return;
  const o = ac.createOscillator();
  o.type = type; sweep(o.frequency, f0, f1, at, dur);
  o.start(at);
  launch(o, null, bus, at, attack, dur, peak, voices);
}
function hiss(type, f0, f1, q, at, attack, dur, peak, prio = 1, bus = sfx) {
  if (!room(prio)) return;
  const s = ac.createBufferSource(), f = ac.createBiquadFilter();
  s.buffer = noiseBuf; s.loop = true;
  f.type = type; f.Q.value = q; sweep(f.frequency, f0, f1, at, dur);
  s.start(at, Math.random() * 0.9);
  launch(s, f, bus, at, attack, dur, peak, voices);
}
/** Time to play at, or -1 when the sound should be skipped (no audio, muted, not playing, or repeated too fast). */
function cue(name, every) {
  if (!ac || state.settings.muted || state.mode !== MODE.PLAYING) return -1;
  const t = ac.currentTime;
  if (name in lastAt && t - lastAt[name] < every) return -1;
  lastAt[name] = t;
  return t + 0.004;
}

// ---- sounds ----
const PENTA = [0, 2, 4, 7, 9];
const note = (base, step) => base * 2 ** (Math.floor(step / 5) + PENTA[((step % 5) + 5) % 5] / 12);

function sJump() {
  const t = cue('jump', 0.09); if (t < 0) return;
  const k = 0.88 + Math.random() * 0.24;
  hiss('bandpass', 420 * k, 1500 * k, 0.9, t, 0.03, 0.2, 0.15);
  tone('sine', 240 * k, 420 * k, t, 0.015, 0.12, 0.05);
}
function sLand(p) {
  const t = cue('land', 0.1); if (t < 0) return;
  for (let i = 0; i < 3; i++) hiss('lowpass', 620 - i * 90, 180, 0.6, t + i * 0.038 + Math.random() * 0.012, 0.003, 0.07, 0.17 - i * 0.04);
  if (p && p.flooded) hiss('bandpass', 2600, 900, 0.8, t, 0.01, 0.24, 0.14);
}
function sRecruit() {
  const before = 'recruit' in lastAt ? lastAt.recruit : -9;
  const t = cue('recruit', 0.045); if (t < 0) return;
  chain = t - before < 0.7 ? Math.min(chain + 1, 9) : 0;
  const f = note(587.33, chain);
  tone('triangle', f, f, t, 0.004, 0.26, 0.3);
  tone('sine', f * 2, f * 2, t + 0.05, 0.004, 0.3, 0.16);
}
function sBox() {
  const t = cue('box', 0.2); if (t < 0) return;
  hiss('highpass', 1800, 4200, 0.5, t, 0.002, 0.16, 0.16);
  for (let i = 0; i < 5; i++) { const f = note(523.25, i < 4 ? i + (i > 1 ? 1 : 0) : 5); tone(i & 1 ? 'triangle' : 'square', f, f, t + i * 0.065, 0.004, i === 4 ? 0.42 : 0.13, i & 1 ? 0.16 : 0.07, 2); }
}
function sPowerStart(p) {
  let t = cue('power', 0.2); if (t < 0) return;
  t += 0.34; // after the fanfare
  if (p.type === 'express') { // card tap, then the rush
    tone('sine', 1975, 1975, t, 0.003, 0.09, 0.2, 2); tone('sine', 2637, 2637, t + 0.1, 0.003, 0.16, 0.2, 2);
    hiss('bandpass', 260, 3200, 1.2, t + 0.1, 0.3, 0.75, 0.3, 2);
    tone('sawtooth', 82, 246, t + 0.1, 0.2, 0.6, 0.07, 2);
  } else if (p.type === 'glide') { // umbrella pops open, air takes over
    hiss('lowpass', 1400, 260, 0.7, t, 0.004, 0.12, 0.34, 2);
    hiss('bandpass', 500, 1500, 0.7, t + 0.06, 0.25, 0.8, 0.14, 2);
    tone('sine', 659.3, 659.3, t + 0.05, 0.04, 0.5, 0.09, 2); tone('sine', 987.8, 987.8, t + 0.17, 0.04, 0.6, 0.08, 2);
  } else hiss('lowpass', 300, 1300, 0.6, t - 0.2, 0.35, 0.75, 0.24, 2); // a crowd rushing in
}
function sPowerEnd(p) {
  if (p.type === 'surge' || !ac || ac.currentTime - (lastAt.box ?? -9) < 0.1) return; // replaced by a new box: its fanfare says it
  const t = cue('powerEnd', 0.2); if (t < 0) return;
  if (p.type === 'express') { hiss('bandpass', 2200, 240, 1, t, 0.02, 0.5, 0.2, 2); tone('sine', 1318, 1318, t, 0.004, 0.12, 0.12, 2); tone('sine', 988, 988, t + 0.12, 0.004, 0.2, 0.12, 2); }
  else { tone('sine', 784, 784, t, 0.01, 0.2, 0.1, 2); tone('sine', 587, 587, t + 0.13, 0.01, 0.3, 0.1, 2); hiss('lowpass', 1100, 200, 0.6, t + 0.05, 0.005, 0.14, 0.24, 2); }
}
function sDoor() {
  const t = cue('door', 0.8); if (t < 0) return;
  for (let i = 0; i < 3; i++) { tone('square', 1046.5, 1046.5, t + i * 0.24, 0.006, 0.17, 0.075, 2); tone('sine', 1046.5, 1046.5, t + i * 0.24, 0.006, 0.17, 0.16, 2); }
}
function sSmash() {
  const t = cue('smash', 0.08); if (t < 0) return;
  hiss('lowpass', 5200, 260, 0.7, t, 0.002, 0.42, 0.5, 2);
  tone('sine', 165, 42, t, 0.003, 0.34, 0.6, 2);
  tone('square', 347, 331, t + 0.02, 0.002, 0.16, 0.05); tone('triangle', 811, 780, t + 0.05, 0.002, 0.26, 0.09); tone('triangle', 1273, 1240, t + 0.11, 0.002, 0.2, 0.05);
}
function sImpact() {
  const t = cue('impact', 0.12); if (t < 0) return;
  tone('sine', 112, 36, t, 0.003, 0.36, 0.7, 2);
  hiss('lowpass', 900, 130, 0.8, t, 0.002, 0.2, 0.42, 2);
  tone('triangle', 311, 175, t + 0.09, 0.01, 0.3, 0.14);
}
function sHazard(p) {
  const t = cue('hazard', 0.12); if (t < 0) return;
  if (p && p.type === 'manhole') { hiss('bandpass', 700, 260, 1.4, t, 0.01, 0.34, 0.6, 2); tone('sine', 420, 110, t, 0.005, 0.26, 0.36); return; }
  if (p && p.type === 'barrier') { hiss('bandpass', 1500, 500, 2, t, 0.002, 0.12, 0.34, 2); tone('triangle', 520, 240, t, 0.002, 0.18, 0.26, 2); return; }
  for (let i = 0; i < 3; i++) { tone('sawtooth', 1500 - i * 260, 110, t + i * 0.055, 0.002, 0.075, 0.13, 2); hiss('highpass', 3000, 5200, 0.8, t + i * 0.055, 0.002, 0.06, 0.18); }
}
function sLost(p) {
  const t = cue('lost', 0.14); if (t < 0) return;
  if (p && p.reason === 'fall') tone('sine', 740, 190, t, 0.02, 0.42, 0.2); else tone('triangle', 392, 247, t, 0.006, 0.22, 0.18);
}
function sStation() {
  const t = cue('station', 1); if (t < 0) return;
  for (let i = 0; i < 2; i++) { const f = i ? 523.25 : 659.25; tone('sine', f, f, t + i * 0.34, 0.006, 1, 0.17, 2); tone('sine', f * 3, f * 3, t + i * 0.34, 0.003, 0.35, 0.03, 2); }
}

// ---- music: wheels over rail joints, with a soft gong line that wakes up as the run gets faster ----
let timer = 0, stepAt = 0, stepNo = 0;
const GONG = [0, -1, -1, 2, -1, -1, 3, -1, 1, -1, -1, 4, -1, 2, -1, -1, 0, -1, -1, 3, -1, -1, 5, -1, 4, -1, -1, 2, -1, 1, -1, -1];
function pulse() {
  const run = !!ac && state.mode === MODE.PLAYING && wanted();
  if (run && !timer) { timer = setInterval(schedule, 90); if (timer && timer.unref) timer.unref(); stepAt = 0; }
  else if (!run && timer) { clearInterval(timer); timer = 0; }
}
function schedule() {
  try {
    if (!ac || ac.state !== 'running' || state.settings.muted) return;
    const now = ac.currentTime;
    if (stepAt < now) stepAt = now + 0.05;
    const heat = Math.min(1, Math.max(0, (state.speed - SPEED_START) / (SPEED_MAX - SPEED_START)));
    const len = 60 / (100 + heat * 44) / 4;
    while (stepAt < now + 0.22) { playStep(stepNo, stepAt, len, heat); stepNo = (stepNo + 1) % 32; stepAt += len; }
  } catch { errors++; }
}
function playStep(n, t, len, heat) {
  const s = n % 8;
  if (s === 0 || s === 1) { // ta-tum
    tone('sine', s ? 92 : 78, 44, t, 0.003, 0.13, s ? 0.34 : 0.26, 0, music);
    hiss('bandpass', s ? 900 : 1250, 420, 1.6, t, 0.002, 0.05, 0.2, 0, music);
  } else if (s === 4 || (s === 5 && heat > 0.15)) {
    tone('sine', 70, 42, t, 0.003, 0.1, 0.2, 0, music);
    hiss('bandpass', s === 5 ? 1500 : 1100, 600, 1.8, t, 0.002, 0.04, 0.13, 0, music);
  }
  if (heat > 0.25 && (n & 1 || heat > 0.7)) hiss('highpass', 6200, 6200, 0.6, t, 0.002, 0.03, 0.035 + heat * 0.05, 0, music);
  if (n === 0) tone('sine', 98, 97, t, 0.012, len * 9, 0.26, 0, music);
  if (n === 16) tone('sine', 73.4, 73, t, 0.012, len * 9, 0.26, 0, music);
  if (GONG[n] >= 0 && (n < 16 ? heat > 0.1 : heat > 0.3)) { const f = note(293.66, GONG[n]); tone('triangle', f * 1.012, f, t, 0.004, 0.34, 0.08 + heat * 0.05, 0, music); }
}

// ---- mode changes and the ending ----
function applyMode() {
  if (!ac) return;
  const t = ac.currentTime;
  if (state.mode === MODE.GAME_OVER) return ending(t);
  world.gain.cancelScheduledValues(t); world.gain.setValueAtTime(1, t);
  glideTo(rain.gain, state.mode === MODE.MENU ? RAIN_MENU : RAIN_PLAY, 0.6);
  while (tails.length) kill(tails[0], tails);
}
/** Everything stops at once. Then a beat of nothing, then one quiet chord. */
function ending(t) {
  world.gain.cancelScheduledValues(t); world.gain.setValueAtTime(0, t);
  while (voices.length) kill(voices[0], voices);
  rain.gain.cancelScheduledValues(t); rain.gain.setValueAtTime(0, t);
  const at = t + 1.25;
  chordNote(110, at, 0.16); chordNote(164.81, at + 0.06, 0.11); chordNote(261.63, at + 0.14, 0.085); chordNote(493.88, at + 0.5, 0.035);
}
function chordNote(f, at, peak) {
  for (let i = 0; i < 2; i++) {
    const o = ac.createOscillator(), lp = ac.createBiquadFilter();
    o.type = i ? 'sine' : 'triangle'; o.frequency.setValueAtTime(f * (i ? 1.0025 : 0.999), at);
    lp.type = 'lowpass'; lp.frequency.setValueAtTime(1100, at); lp.frequency.exponentialRampToValueAtTime(280, at + 6);
    o.start(at);
    launch(o, lp, tail, at, 0.5, 9, peak, tails);
  }
}
function onMode(m) {
  // Coming back from pause must not restart the rain fade or anything else.
  if (!(m.prev === MODE.PAUSED && m.mode === MODE.PLAYING) && m.mode !== MODE.PAUSED) applyMode();
  sync(); pulse();
}
function onRunStart() {
  for (const k in lastAt) delete lastAt[k];
  chain = 0; stepNo = 0; stepAt = 0;
  if (!ac) return;
  while (voices.length) kill(voices[0], voices); // a restart straight out of a run
  while (tails.length) kill(tails[0], tails);
}
function onMute(m) {
  state.settings.muted = !!m;
  try { localStorage.setItem(KEY, m ? '1' : '0'); } catch { /* private mode */ }
  if (!ac) return;
  glideTo(master.gain, m ? 0 : 0.9, 0.03);
}

// ---- wiring ----
function hear(type, fn) { on(type, (p) => { try { fn(p); } catch { errors++; } }); }
export function initAudio() {
  if (inited) return;
  inited = true;
  try { state.settings.muted = localStorage.getItem(KEY) === '1'; } catch { state.settings.muted = false; }
  hear('mode', onMode); hear('run:start', onRunStart); hear('setting:mute', onMute);
  hear('jump', sJump); hear('land', sLand); hear('recruit', sRecruit); hear('box', sBox);
  hear('power:start', sPowerStart); hear('power:end', sPowerEnd); hear('traindoor:near', sDoor);
  hear('smash', sSmash); hear('impact', sImpact); hear('hazard', sHazard); hear('lost', sLost); hear('station', sStation);
  if (typeof window === 'undefined' || !window.addEventListener) return;
  // Kept for good, not just the first tap: iOS can interrupt audio at any time and only a gesture brings it back.
  const opt = { capture: true, passive: true };
  for (const type of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) window.addEventListener(type, gesture, opt);
  window.addEventListener('pageshow', sync); window.addEventListener('focus', sync);
  if (typeof document !== 'undefined' && document.addEventListener) document.addEventListener('visibilitychange', sync);
}
/** For tests and the debug harness. */
export function audioStats() { return { state: ac ? ac.state : 'none', voices: voices.length, tails: tails.length, errors, muted: state.settings.muted }; }
