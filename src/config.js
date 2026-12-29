// MRT-2 Rush: shared constants and jump maths. Lead-owned. Units: virtual px (540 tall), seconds. y grows DOWN.

export const VIEW_W = 960;
export const VIEW_H = 540;
export const DPR_CAP = 2;
export const MAX_DT = 1 / 30;

export const MODE = Object.freeze({ MENU: 'MENU', PLAYING: 'PLAYING', PAUSED: 'PAUSED', GAME_OVER: 'GAME_OVER' });

// ---- tiers: y of the walking surface ----
export const TIER_Y = Object.freeze([452, 352, 252]); // 0 street, 1 MRT-2 platform, 2 footbridge
export const STREET_Y = TIER_Y[0];
export const TIER_STEP = 100;
export const DEATH_Y = 640; // feet below this = commuter lost

// ---- jump: one button, press then hold ----
export const JUMP_V = 640;        // launch speed
export const GRAVITY = 2600;      // falling, or rising after release
export const HOLD_GRAVITY = 1200; // rising while the button is held
export const HOLD_MAX = 0.36;     // seconds that holding helps
export const TAP_MIN = 0.05;      // shortest press that is simulated
export const COYOTE = 0.09;       // may still jump this long after running off an edge
export const JUMP_BUFFER = 0.12;  // a press this early before landing still counts
export const MAX_FALL = 1100;
export const GLIDE_VY = 55;       // terminal fall speed while holding with the umbrella

// ---- horde ----
export const ANCHOR_X = 300;      // screen x of the front commuter
export const HORDE_SPREAD = 210;  // furthest a commuter trails behind the front
export const HORDE_SPACING = 17;  // x distance between neighbours while the crowd is small
export const HORDE_LANES = [0, 5, -4, 8, -7]; // small vertical draw offset (visual only), nearer = positive
export const WAVE_FOLLOW = 0.85;  // jump delay = offset / speed * this (1 = everybody leaves from the same spot)
export const MAX_CROWD = 48;
export const BODY_W = 20;
export const BODY_H = 50;
export const STEP_UP = 16;        // feet this close to a top edge step onto it

// ---- speed ----
export const SPEED_START = 300;
export const SPEED_MAX = 560;
export const SPEED_RAMP = 95;     // seconds constant of the easing
export const MENU_SPEED = 90;
export const speedAt = (t) => SPEED_MAX - (SPEED_MAX - SPEED_START) * Math.exp(-t / SPEED_RAMP);

// ---- time and stations ----
export const MINUTES_PER_SECOND = 1;
export const STATION_SECONDS = 22;
export const LINE_NAME = 'MRT-2';
export const STATIONS = Object.freeze(['Recto', 'Legarda', 'Pureza', 'V. Mapa', 'J. Ruiz', 'Gilmore',
  'Betty Go-Belmonte', 'Araneta Center-Cubao', 'Anonas', 'Katipunan', 'Santolan', 'Marikina-Pasig', 'Antipolo']);

// ---- obstacles ----
// block: pushed through if crowdCount >= need (gives bonus recruits), else knocks off `loss`. Its roof can be run on.
// hazard: knocks out each commuter that touches it, up to `cap`, then it is spent. A tap clears it.
export const OBSTACLES = Object.freeze({
  turnstile: { kind: 'block', need: 4, loss: 2, bonus: 1, w: 64, h: 58 },
  tricycle:  { kind: 'block', need: 4, loss: 2, bonus: 1, w: 104, h: 72 },
  traindoor: { kind: 'block', need: 8, loss: 3, bonus: 2, w: 170, h: 112 },
  jeepney:   { kind: 'block', need: 12, loss: 4, bonus: 2, w: 190, h: 90 },
  bus:       { kind: 'block', need: 12, loss: 5, bonus: 3, w: 250, h: 116 },
  cable:     { kind: 'hazard', cap: 3, w: 46, h: 26 },
  manhole:   { kind: 'hazard', cap: 3, w: 50, h: 8 },
  barrier:   { kind: 'hazard', cap: 2, w: 34, h: 38 },
});

// ---- mystery boxes ----
export const POWERS = Object.freeze({
  glide:   { label: 'UMBRELLA GLIDE', duration: 10 },
  express: { label: 'BEEP CARD EXPRESS', duration: 5, speedMul: 1.6 },
  surge:   { label: 'RUSH HOUR SURGE', duration: 0, recruits: 6 },
});
export const BOX_SIZE = 40;
export const BOX_LIFT = 100; // box centre above the surface it floats over: a tap reaches it

// ---- jump maths: the single source for fairness ----
/** Highest point (px above take-off) for a press lasting `hold` seconds. */
export function jumpPeak(hold) {
  const h = Math.min(HOLD_MAX, Math.max(TAP_MIN, hold));
  const v = JUMP_V - HOLD_GRAVITY * h;
  return JUMP_V * h - HOLD_GRAVITY * h * h / 2 + v * v / (2 * GRAVITY);
}
/** Seconds from take-off until landing on a surface `rise` px higher (negative = lower). 0 if unreachable. */
export function airTime(hold, rise = 0) {
  const h = Math.min(HOLD_MAX, Math.max(TAP_MIN, hold));
  const peak = jumpPeak(h);
  if (rise > peak) return 0;
  const up = h + (JUMP_V - HOLD_GRAVITY * h) / GRAVITY;
  return up + Math.sqrt(2 * (peak - rise) / GRAVITY);
}
/** Widest gap a full hold clears for the WHOLE horde, with a human take-off window of `windowS` seconds. */
export function maxGap(speed, rise = 0, windowS = 0.2) {
  const t = airTime(HOLD_MAX, rise);
  if (!t) return 0;
  return Math.max(0, speed * (t - windowS) - HORDE_SPREAD * (1 - WAVE_FOLLOW));
}

export const PALETTE = Object.freeze({
  ink: '#1a1630', night: '#231c46', dusk: '#4a3a7c', haze: '#8a6fae', glow: '#ffb545',
  line: '#7b3fb5', lineDeep: '#4d2380', tactile: '#ffcf2e', concrete: '#8d8aa3', concreteDark: '#5a5675',
  road: '#38344f', flood: '#5f86a8', train: '#e9ecf5', trainBlue: '#2456b8', white: '#f6f3ea',
  danger: '#ff4d3d', good: '#57e08f',
});
