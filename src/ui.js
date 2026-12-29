// MRT-2 Rush: HUD, menu, pause, portrait guard and the ending. DOM only, touched only on change.
import { MODE, POWERS, STATIONS } from './config.js';
import { state, on, emit } from './state.js';

export const HEADLINE = "Filipinos don't deserve this. We deserve better public transportation.";
export const RESTART_LOCK = 0.95; // seconds the ending ignores restart input
const HEADLINE_AT = 0.4;          // black and silent until then
const COUNT_STEP = 0.6;
const SURGE_SHOW = 1.8;           // surge has no duration: how long its label stays

// 5x7 LED glyphs, one byte per column, lowest bit on top
const GLYPHS = {
  A: '7E1111117E', B: '7F49494936', C: '3E41414122', D: '7F4141221C', E: '7F49494941', F: '7F09090901', G: '3E4149497A',
  H: '7F0808087F', I: '00417F4100', J: '2040413F01', K: '7F08142241', L: '7F40404040', M: '7F020C027F', N: '7F0408107F',
  O: '3E4141413E', P: '7F09090906', Q: '3E4151215E', R: '7F09192946', S: '4649494931', T: '01017F0101', U: '3F4040403F',
  V: '1F2040201F', W: '3F4038403F', X: '6314081463', Y: '0708700807', Z: '6151494543', ' ': '0000000000', ':': '0036360000',
  0: '3E5149453E', 1: '00427F4000', 2: '4261514946', 3: '2141454B31', 4: '1814127F10', 5: '2745454539', 6: '3C4A494930',
  7: '0171090503', 8: '3649494936', 9: '064949291E',
};
/** SVG markup for a line of LED text. */
export function ledSvg(text) {
  let lit = '', dim = '';
  for (let i = 0; i < text.length; i++) {
    const g = GLYPHS[text[i]] || GLYPHS[' '];
    for (let c = 0; c < (i < text.length - 1 ? 6 : 5); c++) {
      const bits = parseInt(g.slice(c * 2, c * 2 + 2) || '0', 16);
      for (let r = 0; r < 7; r++) {
        const dot = `M${i * 6 + c + 0.5} ${r + 0.5}h.01`;
        if (bits >> r & 1) lit += dot; else dim += dot;
      }
    }
  }
  return `<svg class="led-svg" viewBox="0 0 ${text.length * 6 - 1} 7" aria-hidden="true"><path class="dim" d="${dim}"/><path class="lit" d="${lit}"/></svg>`;
}

const IDS = ['stage', 'menu', 'menu-led', 'route-dots', 'route-dots-in', 'btn-start', 'hud', 'hud-crowd', 'crowd-num', 'hud-minutes',
  'minutes-led', 'hud-station', 'station-name', 'hud-power', 'power-label', 'power-fill', 'btn-mute', 'btn-pause', 'pause',
  'pause-station', 'btn-resume', 'btn-restart', 'btn-pause-mute', 'count', 'count-led', 'over', 'headline', 'stat-peak',
  'stat-left', 'stat-minutes', 'stat-best', 'btn-again', 'rotate', 'live'];
const el = {};
let count = 0, countShown = 0, guardPaused = false, overT = 0, beat = 0, armed = false;
let keyRepeat = false, swallowClick = false, poll = 0, menuT = 0, wait = 47;
let crowd = -1, minutes = -1, muted = null, powerType = null, fill = -1, surgeT = 0;

const calm = () => state.settings.reducedMotion;
const unlocked = () => state.mode === MODE.GAME_OVER && overT >= RESTART_LOCK;
function play(node, frames, ms) { if (node.animate && !calm()) node.animate(frames, ms); }

// ---- layers ----
/** One place decides which layers show, from mode + guard + countdown. */
function layout() {
  const paused = state.mode === MODE.PAUSED;
  const panel = paused && !count && !state.portrait;
  el.stage.setAttribute('data-mode', state.mode);
  el.rotate.hidden = !state.portrait;
  el.over.hidden = state.mode !== MODE.GAME_OVER;
  el.count.hidden = !count || state.portrait;
  const opened = panel && el.pause.hidden;
  el.pause.hidden = !panel;
  el.hud.inert = panel || state.portrait || state.mode === MODE.GAME_OVER;
  el.menu.inert = state.portrait || state.mode !== MODE.MENU;
  el.over.inert = state.portrait;
  if (opened) {
    el['pause-station'].textContent = STATIONS[state.stationIndex];
    el['btn-resume'].focus();
  }
}
function startCount() {
  if (state.mode !== MODE.PAUSED || count || state.portrait) return;
  count = 3 * COUNT_STEP; countShown = 0;
  layout();
}
function stopCount() { count = 0; countShown = 0; }

/** Exported for tests; the browser calls it through resize events and a slow poll. */
export function checkPortrait() {
  const now = window.innerHeight > window.innerWidth;
  if (now === state.portrait) return;
  state.portrait = now;
  if (now) {
    // A run that was live, or was about to be, comes back by itself. One the player paused does not.
    guardPaused = state.mode === MODE.PLAYING || count > 0;
    stopCount();
    emit('request:pause');
    layout();
  } else {
    const back = guardPaused && state.mode === MODE.PAUSED;
    guardPaused = false;
    if (back) startCount(); else layout();
  }
}

// ---- actions ----
function goLandscape() {
  try {
    const lock = () => {
      try { const p = screen.orientation.lock('landscape'); if (p && p.catch) p.catch(() => {}); } catch { /* unsupported */ }
    };
    const root = document.documentElement;
    if (document.fullscreenElement || !root.requestFullscreen) { lock(); return; }
    const p = root.requestFullscreen({ navigationUI: 'hide' });
    if (p && p.then) p.then(lock, () => {}); else lock();
  } catch { /* unsupported */ }
}
function start() { if (state.mode === MODE.MENU && !state.portrait) emit('request:start'); }
function again() { if (unlocked() && !state.portrait) emit('request:restart'); }
function toggleMute() { emit('setting:mute', !state.settings.muted); }
function pauseKey() {
  if (state.portrait) return;
  if (state.mode === MODE.PLAYING) emit('request:pause');
  else if (state.mode === MODE.PAUSED) { if (count) { stopCount(); layout(); } else startCount(); }
}
const ACTIONS = {
  'btn-start': start,
  'btn-mute': toggleMute,
  'btn-pause-mute': toggleMute,
  'btn-pause': pauseKey,
  'btn-resume': startCount,
  'btn-restart': () => { if (state.mode === MODE.PAUSED && !state.portrait) { stopCount(); emit('request:restart'); } },
  'btn-again': again,
};
/** Enter/Space from input.js. A focused button wins; the browser's own click for that key is then dropped. */
function confirm() {
  if (keyRepeat || state.portrait) return;
  const a = document.activeElement, id = a && a.id;
  swallowClick = true;
  if (state.mode === MODE.GAME_OVER) again();
  else if (state.mode === MODE.MENU) (id === 'btn-mute' ? toggleMute : start)();
  else if (state.mode === MODE.PAUSED) {
    if (id === 'btn-restart' || id === 'btn-pause-mute' || (count && id === 'btn-pause') || id === 'btn-mute') ACTIONS[id]();
    else startCount();
  }
}
function bindButton(id) {
  // In play the other thumb may be holding a jump, and browsers send no click for a second finger. So act on touch down.
  const live = id === 'btn-mute' || id === 'btn-pause';
  let touched = -1e9;
  if (live) el[id].addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch') return;
    touched = e.timeStamp;
    ACTIONS[id]();
  });
  el[id].addEventListener('click', (e) => {
    if (live && e.detail > 0 && e.timeStamp - touched < 1000) { el[id].blur(); return; } // already done on touch down
    if (e.detail === 0 && swallowClick) return;
    // Pointer clicks on the ending must also have begun after the lock, or frantic taps would skip the message.
    if (id === 'btn-again' && e.detail > 0 && !armed) return;
    if (e.detail > 0 && (id === 'btn-mute' || id === 'btn-pause')) el[id].blur(); // so Space keeps jumping
    ACTIONS[id]();
  });
}

function onMode() {
  stopCount();
  if (state.mode !== MODE.PAUSED) guardPaused = false;
  if (state.mode === MODE.GAME_OVER) {
    overT = 0; beat = 0; armed = false;
    el['btn-again'].disabled = true;
    el.over.setAttribute('data-beat', '0');
    el.live.textContent = '';
  }
  layout();
  if (state.mode === MODE.PLAYING && document.activeElement && document.activeElement.blur) document.activeElement.blur();
}
function onOver(r) {
  el['stat-peak'].textContent = r.peak;
  el['stat-left'].textContent = r.left;
  el['stat-minutes'].textContent = r.minutes;
  el['stat-best'].textContent = r.best.minutes;
}
/** Unusual fallback fonts are wider: shrink the headline until everything fits. */
function fitEnding() {
  for (let f = 1; f >= 0.6; f -= 0.05) {
    el.over.style.setProperty('--fit', f.toFixed(2));
    if (el.over.scrollHeight <= el.over.clientHeight && el.headline.scrollWidth <= el.headline.clientWidth) break;
  }
}
function onStation(s) {
  el['station-name'].textContent = s.name;
  // hard on/off flips like a sign lamp, slow enough (under 3 a second) to be safe
  const lit = { backgroundColor: '#f6f3ea', color: '#4d2380', easing: 'step-end' }, rest = { backgroundColor: '#4d2380', color: '#f6f3ea', easing: 'step-end' };
  play(el['hud-station'], [lit, rest, lit, rest], 1200);
}
function onResize() { checkPortrait(); if (state.mode === MODE.GAME_OVER) fitEnding(); }

export function initUI() {
  for (const id of IDS) el[id] = document.getElementById(id);
  count = countShown = overT = beat = poll = menuT = surgeT = 0;
  crowd = minutes = fill = -1; muted = powerType = null; wait = 47;
  guardPaused = armed = swallowClick = keyRepeat = false;

  let dots = '';
  for (let i = 0; i < STATIONS.length; i++) dots += `M${(8 + i * 19).toFixed(1)} 6h.01`;
  el['route-dots'].setAttribute('d', dots);
  el['route-dots-in'].setAttribute('d', dots);
  el['menu-led'].innerHTML = ledSvg(`NEXT TRAIN: ${wait} MINS`);

  for (const id in ACTIONS) bindButton(id);
  el['btn-again'].addEventListener('pointerdown', () => { armed = unlocked(); });
  // pointerup, not pointerdown: browsers only allow fullscreen from the end of a touch
  el.stage.addEventListener('pointerup', (e) => {
    const t = e.target, touch = e.pointerType === 'touch';
    if (state.portrait) { if (touch) goLandscape(); return; }
    if (t && t.closest && t.closest('button, a, [data-ui]')) {
      if (touch && armed && t.closest('#btn-again')) goLandscape();
      return;
    }
    if (state.mode !== MODE.MENU) return;
    if (touch) goLandscape();
    start();
  });
  const block = (e) => e.preventDefault();
  for (const type of ['contextmenu', 'gesturestart', 'dblclick', 'selectstart']) el.stage.addEventListener(type, block);
  window.addEventListener('keydown', (e) => { keyRepeat = e.repeat; if (!e.repeat) swallowClick = false; }, true);
  window.addEventListener('keyup', () => { keyRepeat = false; setTimeout(() => { swallowClick = false; }, 0); }, true);
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', onResize);
  document.addEventListener('visibilitychange', () => { if (document.hidden && count) { stopCount(); layout(); } });

  on('mode', onMode);
  on('run:over', onOver);
  on('station', onStation);
  on('power:start', (p) => { if (p && p.type === 'surge') surgeT = SURGE_SHOW; });
  on('run:start', () => { surgeT = 0; });
  on('confirm', confirm);
  on('key:pause', pauseKey);
  on('key:mute', toggleMute);
  layout();
  checkPortrait();
}

function updateHud(dt) {
  if (state.crowdCount !== crowd) {
    const up = state.crowdCount > crowd;
    crowd = state.crowdCount;
    el['crowd-num'].textContent = crowd;
    el['hud-crowd'].setAttribute('aria-label', `Crowd ${crowd}`);
    play(el['crowd-num'], [{ transform: up ? 'scale(1.28)' : 'translateY(4px)' }, { transform: 'none' }], 180);
  }
  const m = Math.floor(state.rushHourMinutes);
  if (m !== minutes) {
    minutes = m;
    el['minutes-led'].innerHTML = ledSvg(`${m < 10 ? ' ' : ''}${m} MIN`);
    el['hud-minutes'].setAttribute('aria-label', `Rush hour ${m} minutes`);
  }
  if (surgeT > 0 && state.mode === MODE.PLAYING) surgeT -= dt;
  const p = state.power, timed = p.type && p.duration > 0;
  const type = timed ? p.type : surgeT > 0 ? 'surge' : null;
  if (type !== powerType) {
    powerType = type;
    el['hud-power'].hidden = !type;
    if (type) el['power-label'].textContent = POWERS[type].label;
  }
  if (type) {
    const f = Math.round((timed ? Math.max(0, Math.min(1, p.time / p.duration)) : surgeT / SURGE_SHOW) * 250) / 250;
    if (f !== fill) { fill = f; el['power-fill'].style.transform = `scaleX(${f})`; }
  }
}

export function updateUI(dt) {
  if ((poll += dt) > 0.5) { poll = 0; checkPortrait(); }
  if (state.settings.muted !== muted) {
    muted = state.settings.muted;
    for (const id of ['btn-mute', 'btn-pause-mute']) el[id].setAttribute('aria-pressed', String(muted));
    el['btn-pause-mute'].textContent = muted ? 'Muted' : 'Mute';
  }
  if (state.mode === MODE.MENU) {
    // The wait only ever gets longer.
    if ((menuT += dt) > 6 && wait < 99) { menuT = 0; wait++; el['menu-led'].innerHTML = ledSvg(`NEXT TRAIN: ${wait} MINS`); }
  } else if (state.mode === MODE.GAME_OVER) {
    if (beat < 2) {
      overT += dt;
      if (beat === 0 && overT >= HEADLINE_AT) {
        beat = 1; fitEnding();
        el.over.setAttribute('data-beat', '1');
        el.live.textContent = HEADLINE;
      }
      if (unlocked()) {
        beat = 2;
        el.over.setAttribute('data-beat', '2');
        el['btn-again'].disabled = false;
        el['btn-again'].focus();
      }
    }
  } else {
    updateHud(dt);
    if (count) {
      count -= dt;
      if (count <= 0) { stopCount(); emit('request:resume'); layout(); return; }
      const n = Math.ceil(count / COUNT_STEP);
      if (n !== countShown) { countShown = n; el['count-led'].innerHTML = ledSvg(String(n)); }
    }
  }
}
