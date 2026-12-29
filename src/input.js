// MRT-2 Rush: one button. Touch, mouse or keyboard become jump:press / jump:release.
import { MODE } from './config.js';
import { state, on, emit } from './state.js';

const UI = 'button, a, [data-ui]';
const JUMP_KEYS = { Space: true, ArrowUp: true, KeyW: true };
const HARD = { passive: false };

let owner = null; // what holds the button: 'p<pointerId>' or a key code; null = up

const playing = () => state.mode === MODE.PLAYING && !state.portrait;
const isUi = (t) => !!(t && t.closest && t.closest(UI));

function press(who) {
  if (owner !== null) emit('jump:release'); // a new finger while one is down is a new press, and takes over
  owner = who;
  emit('jump:press');
}
function release() {
  if (owner === null) return;
  owner = null;
  emit('jump:release');
}
function stop(e) { if (e.cancelable !== false) e.preventDefault(); }

export function initInput(stage) {
  if (stage.style) {
    stage.style.touchAction = 'none';
    stage.style.userSelect = 'none';
    stage.style.webkitUserSelect = 'none';
    stage.style.webkitTouchCallout = 'none';
  }

  stage.addEventListener('pointerdown', (e) => {
    if (isUi(e.target) || !playing()) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    stop(e);
    press('p' + e.pointerId);
  }, HARD);
  const lift = (e) => { if (owner === 'p' + e.pointerId) release(); };
  window.addEventListener('pointerup', lift);
  window.addEventListener('pointercancel', lift);
  // A mouse button let go outside the window sends no pointerup.
  window.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && e.buttons === 0) lift(e); });

  // Older iOS ignores touch-action: stop scroll and double-tap zoom here. Only in play, so menu taps still click.
  const block = (e) => { if (!isUi(e.target) && playing()) stop(e); };
  stage.addEventListener('touchstart', block, HARD);
  stage.addEventListener('touchmove', block, HARD);
  stage.addEventListener('touchend', block, HARD);
  stage.addEventListener('contextmenu', stop);
  stage.addEventListener('dblclick', stop);
  stage.addEventListener('selectstart', stop);
  stage.addEventListener('dragstart', stop);
  document.addEventListener('gesturestart', stop, HARD);

  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const jump = JUMP_KEYS[e.code] === true;
    const go = e.code === 'Space' || e.code === 'Enter';
    // Auto-repeat must neither jump again nor "click" a restart button that has just taken focus.
    if (e.repeat) { if (jump || go) stop(e); return; }
    if (state.mode === MODE.PLAYING) {
      if (jump) { stop(e); if (playing()) press(e.code); return; }
    } else if (go) {
      if (isUi(e.target)) return; // the focused button handles it natively
      stop(e);
      emit('confirm');
      return;
    }
    if (e.code === 'KeyP' || e.code === 'Escape') emit('key:pause');
    else if (e.code === 'KeyM') emit('key:mute');
  });
  window.addEventListener('keyup', (e) => {
    if (JUMP_KEYS[e.code] === true && state.mode === MODE.PLAYING) stop(e); // no click on a focused button
    if (owner === e.code) release();
  });

  window.addEventListener('blur', release);
  window.addEventListener('pagehide', release);
  document.addEventListener('visibilitychange', () => { if (document.hidden) release(); });
  on('mode', release);
}
