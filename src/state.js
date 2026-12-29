// Puno Na Po: the single source of truth and the event bus. Lead-owned.
import { MODE, SPEED_START, VIEW_W, VIEW_H } from './config.js';

export const state = {
  mode: MODE.MENU,
  time: 0,            // seconds since load, always runs
  runTime: 0,
  speed: 0,           // world px/s right now (includes express)
  scrollX: 0,         // world x of the screen's left edge
  crowdCount: 1,      // written only by crowd.js (and resetRun)
  peakCrowd: 1,       // written only by crowd.js
  commutersLeftBehind: 0, // via leaveBehind()
  rushHourMinutes: 0,
  stationIndex: 0,
  lap: 0,
  power: { type: null, time: 0, duration: 0 }, // written only by entities.js
  platforms: [],      // level.js: { x, w, y, tier, kind, flooded, seed }
  obstacles: [],      // level.js: see CONTRACT.md
  runners: [],        // crowd.js: live commuters, front first
  best: { minutes: 0, peak: 0 },
  view: { w: VIEW_W, h: VIEW_H, top: 0, scale: 1, dpr: 1 }, // visible virtual rect: x 0..w, y top..540 (top <= 0)
  portrait: false,    // ui.js
  settings: { muted: false, lowFps: false, reducedMotion: false },
};

export function resetRun() {
  state.runTime = 0;
  state.speed = SPEED_START;
  state.scrollX = 0;
  state.crowdCount = 1;
  state.peakCrowd = 1;
  state.commutersLeftBehind = 0;
  state.rushHourMinutes = 0;
  state.stationIndex = 0;
  state.lap = 0;
  state.power.type = null;
  state.power.time = 0;
  state.power.duration = 0;
}

export function leaveBehind(n = 1) { state.commutersLeftBehind += n; }

const subs = new Map();
export function on(type, fn) {
  if (!subs.has(type)) subs.set(type, []);
  subs.get(type).push(fn);
  return () => { const a = subs.get(type); const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); };
}
export function emit(type, payload) {
  const a = subs.get(type);
  if (a) for (let i = 0; i < a.length; i++) a[i](payload);
}
