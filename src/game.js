// MRT-2 Rush: loop, modes, clock, camera and render order. Lead-owned.
import { MODE, MAX_DT, VIEW_W, VIEW_H, DPR_CAP, MENU_SPEED, MINUTES_PER_SECOND, STATION_SECONDS, STATIONS, POWERS, speedAt } from './config.js';
import { state, emit, on, resetRun } from './state.js';
import { setSpriteRes, warmSprites } from './sprites.js';

const BEST_KEY = 'mrt2rush.best';
let canvas = null, ctx = null, sys = null, trauma = 0, freeze = 0, last = 0, slow = 0, dprCap = DPR_CAP;

function setMode(mode) {
  if (mode === state.mode) return;
  const prev = state.mode;
  state.mode = mode;
  emit('mode', { mode, prev });
}
function resetSystems() {
  sys.level.resetLevel(); sys.crowd.resetCrowd(); sys.entities.resetEntities(); sys.world.resetWorld();
}
function startRun() {
  resetRun(); resetSystems(); trauma = 0; freeze = 0;
  setMode(MODE.PLAYING);
  emit('run:start');
  emit('station', { index: 0, name: STATIONS[0], lap: 0 });
}
function endRun() {
  if (state.mode !== MODE.PLAYING) return;
  const minutes = Math.floor(state.rushHourMinutes);
  const isBest = minutes > state.best.minutes || (minutes === state.best.minutes && state.peakCrowd > state.best.peak);
  if (isBest) {
    state.best.minutes = minutes; state.best.peak = state.peakCrowd;
    try { localStorage.setItem(BEST_KEY, JSON.stringify(state.best)); } catch { /* private mode */ }
  }
  state.speed = 0; trauma = 0; freeze = 0;
  setMode(MODE.GAME_OVER);
  emit('run:over', { minutes, peak: state.peakCrowd, left: state.commutersLeftBehind, station: STATIONS[state.stationIndex], isBest, best: state.best });
}

function hit(amount, stop) {
  trauma = Math.min(1, trauma + amount);
  // Never stack stops: a second hit during one is absorbed. No stops in express, where smashes come in a stream.
  if (stop && freeze <= 0 && canvas && state.power.type !== 'express') freeze = stop;
}

export function initGame(systems, canvasEl) {
  sys = systems;
  on('request:start', () => { if (state.mode === MODE.MENU || state.mode === MODE.GAME_OVER) startRun(); });
  on('request:restart', () => { if (state.mode !== MODE.MENU) startRun(); });
  on('request:pause', () => { if (state.mode === MODE.PLAYING) setMode(MODE.PAUSED); });
  on('request:resume', () => { if (state.mode === MODE.PAUSED) setMode(MODE.PLAYING); });
  on('crowd:empty', endRun);
  // Feedback in proportion: losing one person is a nudge, a jeepney is an event. `freeze` is a very short hit-stop.
  on('smash', (e) => { if (e.w > 60) hit(e.w > 150 ? 0.7 : 0.45, e.w > 150 ? 0.05 : 0.03); });
  on('impact', () => hit(0.8, 0.09));
  on('lost', (e) => { if (e.reason === 'hazard') hit(0.3, 0); });
  try {
    const b = JSON.parse(localStorage.getItem(BEST_KEY));
    if (b && b.minutes >= 0 && b.peak >= 0) { state.best.minutes = b.minutes; state.best.peak = b.peak; }
  } catch { /* no storage */ }
  resetRun(); resetSystems();
  state.speed = MENU_SPEED;
  if (canvasEl) {
    canvas = canvasEl; ctx = canvas.getContext('2d', { alpha: false });
    state.settings.reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    addEventListener('resize', resize);
    addEventListener('orientationchange', resize);
    if (window.visualViewport) visualViewport.addEventListener('resize', resize);
    resize();
  }
}

/** Uniform scale only. 16:9 and wider: 540 tall, extra width shows more road. Narrower: 960 wide, extra height is sky. */
export function fitView(cssW, cssH, dpr) {
  const v = state.view;
  v.scale = Math.min(cssH / VIEW_H, cssW / VIEW_W);
  v.w = cssW / v.scale;
  v.h = cssH / v.scale;
  v.top = VIEW_H - v.h;
  v.dpr = dpr;
}
function resize() {
  const w = Math.max(1, canvas.clientWidth), h = Math.max(1, canvas.clientHeight);
  const dpr = Math.min(dprCap, window.devicePixelRatio || 1);
  fitView(w, h, dpr);
  const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
  if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
  setSpriteRes(state.view.scale * dpr);
  emit('view', state.view);
}

/** One simulation tick, no drawing: tests call this directly. */
export function step(dt) {
  if (state.mode === MODE.PLAYING) {
    state.runTime += dt;
    const express = state.power.type === 'express' ? POWERS.express.speedMul : 1;
    const target = speedAt(state.runTime) * express;
    state.speed += (target - state.speed) * Math.min(1, dt * 6);
    state.scrollX += state.speed * dt;
    state.rushHourMinutes += dt * MINUTES_PER_SECOND;
    const n = Math.floor(state.runTime / STATION_SECONDS);
    const idx = n % STATIONS.length;
    if (idx !== state.stationIndex) {
      state.stationIndex = idx; state.lap = Math.floor(n / STATIONS.length);
      emit('station', { index: idx, name: STATIONS[idx], lap: state.lap });
    }
    sys.level.updateLevel(dt);
    sys.crowd.updateCrowd(dt);
    if (state.mode !== MODE.PLAYING) return;
    sys.entities.updateEntities(dt);
    sys.world.updateWorld(dt);
  } else if (state.mode === MODE.MENU) {
    state.speed = MENU_SPEED;
    state.scrollX += state.speed * dt;
    sys.level.updateLevel(dt);
    sys.crowd.updateCrowd(dt);
    sys.world.updateWorld(dt);
  }
}

export function render() {
  const v = state.view, k = v.scale * v.dpr;
  let sx = 0, sy = 0;
  if (trauma > 0 && !state.settings.reducedMotion && state.mode === MODE.PLAYING) {
    const a = trauma * trauma; // squared: small knocks stay subtle, big ones hit
    sx = (Math.sin(state.time * 51) + Math.sin(state.time * 83)) * 6 * a; sy = Math.sin(state.time * 69) * 6 * a;
  }
  ctx.setTransform(k, 0, 0, k, sx * k, (sy - v.top) * k);
  sys.world.drawBackground(ctx);
  sys.level.drawLevel(ctx);
  sys.entities.drawEntities(ctx);
  sys.crowd.drawCrowd(ctx);
  sys.world.drawForeground(ctx);
  sys.entities.drawPopups(ctx);
}

function frame(now) {
  requestAnimationFrame(frame);
  const raw = Math.min(0.25, (now - last) / 1000 || 0);
  last = now;
  const dt = Math.min(MAX_DT, raw);
  state.time += dt;
  if (state.mode === MODE.PLAYING) trauma = Math.max(0, trauma - dt * 2.4);
  if (freeze > 0 && state.mode === MODE.PLAYING) freeze -= raw; else step(dt);
  sys.ui.updateUI(dt);
  if (state.mode !== MODE.GAME_OVER) render();
  if (state.mode === MODE.MENU || state.mode === MODE.PLAYING) warmSprites(1);
  // Budget phones: when frames stay over ~22ms for 2s, drop resolution once and ask the world to draw less.
  if (state.mode === MODE.PLAYING && !state.settings.lowFps) {
    slow = raw > 0.022 && raw < 0.2 ? slow + raw : Math.max(0, slow - raw * 2);
    if (slow > 2) { state.settings.lowFps = true; dprCap = 1.25; resize(); emit('fps:low'); render(); } // resizing wipes the canvas: draw again or one black frame shows
  }
}
export function startLoop() { last = performance.now(); requestAnimationFrame(frame); }
