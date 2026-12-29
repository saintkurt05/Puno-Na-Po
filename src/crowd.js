// Puno Na Po: the horde. Every commuter is its own body; one button press rolls through the pack front to back.
import {
  MODE, ANCHOR_X, HORDE_SPREAD, HORDE_SPACING, HORDE_LANES, WAVE_FOLLOW, MAX_CROWD, BODY_W, BODY_H, STEP_UP,
  JUMP_V, GRAVITY, HOLD_GRAVITY, HOLD_MAX, TAP_MIN, COYOTE, JUMP_BUFFER, MAX_FALL, GLIDE_VY, STREET_Y, DEATH_Y,
} from './config.js';
import { state, on, emit, leaveBehind } from './state.js';
import { drawCommuter, LOOK_COUNT } from './sprites.js';

const HALF = BODY_W / 2;
const FOOT = 8;                 // feet still hold this far past an edge
const HAZARD_INSET = 6;
const MAX_LAG = HORDE_SPREAD * (1 - WAVE_FOLLOW); // nobody takes off further than this behind the leader's spot
const EASE = 5;                 // how eagerly a commuter closes on its slot (1/s)
const EASE_FWD = 220;           // px/s, catching up on the ground
const EASE_FWD_AIR = 60;        // px/s, catching up in the air (never drifts BACK in the air: that would shorten jumps)
const EASE_BACK = 0.55;         // share of run speed a newcomer may give up while drifting to the tail
const PULL_UP = 700;            // px/s, express lifting somebody who was already falling into a gap
const SQUASH_TIME = 0.15;
const SQUASH_MAX_CROWD = 24;

// ---- button presses, shared by the whole horde. Each commuter walks through them with its own `seq` ----
const RING = 64;
const pressX = new Float64Array(RING);    // scrollX when the button went down
const pressHold = new Float64Array(RING); // seconds held so far
let presses = 0;                          // total this run
let down = false;                         // the newest press is still held

// ---- surfaces near the horde, rebuilt each step ----
const SURF = 64;
const sL = new Float64Array(SURF), sR = new Float64Array(SURF), sY = new Float64Array(SURF), sWet = new Uint8Array(SURF);
let surfaces = 0;

// ---- lost bodies ----
const bodies = [];
for (let i = 0; i < 24; i++) bodies.push({ on: false, x: 0, y: 0, vx: 0, vy: 0, rot: 0, spin: 0, look: 0, t: 0 });
let nextBody = 0;

const arrivals = [];     // recruits that asked to join while the horde was being stepped
let busy = false, empty = false, ready = false;
let lastScroll = 0, nextId = 0, runId = 0, live = 0, lead = 0, express = false, gliding = false;
let lossN = 0, lossX = 0, lossY = 0, lossQuiet = 0, lossAge = 0;

export function initCrowd() {
  if (ready) return;
  ready = true;
  on('jump:press', () => {
    const k = presses % RING;
    pressX[k] = state.scrollX; pressHold[k] = 0;
    presses++; down = true;
  });
  on('jump:release', () => { down = false; });
  on('recruit', (e) => {
    if (state.mode !== MODE.PLAYING || empty) return;
    if (busy) arrivals.push(e.x, e.y, e.look); else join(e.x, e.y, e.look);
  });
}

function makeRunner(x, y, look) {
  const id = nextId++;
  const h = (id * 0.61803398875) % 1; // evenly scattered, same every run
  return {
    x, y, vy: 0, grounded: false, look: look % LOOK_COUNT,
    off: state.scrollX + ANCHOR_X - x, // distance behind the front
    prevX: x, prevY: y, id, lane: id % HORDE_LANES.length,
    jitter: h * 2 - 1, phase: h, pace: 0.94 + h * 0.12,
    seq: presses, held: false, heldSeq: -1, pressT: 0,
    riseT: 0, boostEnd: 0, jumped: false, airT: 0, buffer: 0,
    safe: true,                      // cannot fall until it has touched real ground once
    standY: Math.min(y, STREET_Y), floorY: y, squash: 0, squashT: 0, dead: false, why: '',
  };
}

export function resetCrowd() {
  runId++; nextId = 0; presses = 0; down = false; empty = false; busy = false;
  arrivals.length = 0; lossN = 0; lead = 0;
  for (let i = 0; i < bodies.length; i++) bodies[i].on = false;
  lastScroll = state.scrollX;
  state.runners.length = 0;
  const r = makeRunner(state.scrollX + ANCHOR_X, STREET_Y, 0);
  r.grounded = true;
  state.runners.push(r);
  state.crowdCount = 1; state.peakCrowd = 1; live = 1;
}

/** World distance the front covers between a press and this commuter acting on it. */
function lagOf(r) {
  const rel = Math.max(0, r.off - lead);
  return rel - Math.min(rel * (1 - WAVE_FOLLOW), MAX_LAG);
}

function join(x, y, look) {
  const runners = state.runners;
  if (runners.length >= MAX_CROWD) return;
  const r = makeRunner(x, y, look | 0);
  // Take part in presses whose wave has not passed this spot yet, or that are still held.
  let s = presses;
  const oldest = Math.max(0, presses - RING);
  while (s > oldest && ((down && s === presses) || state.scrollX - pressX[(s - 1) % RING] < lagOf(r))) s--;
  r.seq = s;
  runners.push(r);
  live++;
  state.crowdCount = runners.length;
  if (runners.length > state.peakCrowd) state.peakCrowd = runners.length;
  emit('crowd', { count: runners.length, delta: 1 });
}

// ---- one commuter, one step ----
function takeOff(r) {
  r.vy = -JUMP_V; r.grounded = false; r.jumped = true;
  r.riseT = 0; r.boostEnd = r.held ? HOLD_MAX : TAP_MIN;
  r.buffer = 0; r.squash = -0.16; r.squashT = SQUASH_TIME;
  if (r === state.runners[0]) emit('jump');
}
function letGo(r) {
  r.held = false;
  if (r.riseT < r.boostEnd) r.boostEnd = Math.max(TAP_MIN, r.riseT);
}
function pushDown(r, late) {
  if (r.held) letGo(r);
  r.held = true; r.heldSeq = r.seq; r.seq++;
  r.pressT = late;
  if (r.grounded || (!r.jumped && r.airT <= COYOTE)) takeOff(r); else r.buffer = JUMP_BUFFER;
}
/** Exact motion for s seconds under gravity g with a top fall speed. */
function drop(r, s, g, cap) {
  if (r.vy >= cap) { r.vy = cap; r.y += cap * s; return; }
  const toCap = (cap - r.vy) / g;
  const a = Math.min(s, toCap);
  r.y += r.vy * a + g * a * a / 2;
  r.vy += g * a;
  if (s > toCap) { r.vy = cap; r.y += cap * (s - toCap); }
}
function fly(r, s) {
  if (r.held) r.pressT += s;
  if (r.grounded) return;
  r.airT += s; r.buffer -= s;
  if (r.riseT < r.boostEnd) {
    const a = Math.min(s, r.boostEnd - r.riseT);
    r.y += r.vy * a + HOLD_GRAVITY * a * a / 2;
    r.vy += HOLD_GRAVITY * a;
    r.riseT = a < s ? r.boostEnd : r.riseT + a;
    s -= a;
  }
  if (s > 0) {
    if (gliding && r.held) {
      const up = r.vy < 0 ? Math.min(s, -r.vy / GRAVITY) : 0;
      if (up > 0) drop(r, up, GRAVITY, MAX_FALL);
      if (s > up) drop(r, s - up, GRAVITY, GLIDE_VY);
    } else drop(r, s, GRAVITY, MAX_FALL);
  }
}
/** Vertical motion for the step, split exactly where this commuter's press and release fall inside it. */
function act(r, dt, dist) {
  let t = 0;
  if (r.seq < presses - RING) r.seq = presses - RING;
  for (;;) {
    let up = Infinity, press = Infinity, late = 0;
    if (r.held) {
      const newest = r.heldSeq === presses - 1;
      if (!(newest && down)) up = t + Math.max(0, pressHold[r.heldSeq % RING] - r.pressT);
    }
    if (r.seq < presses) {
      const before = state.scrollX - dist - pressX[r.seq % RING], lag = lagOf(r);
      const at = dist > 0 ? (lag - before) / dist * dt : (lag <= before ? 0 : Infinity);
      press = Math.max(t, at);
      if (t - at > dt * 1.5) late = Math.min(t - at, pressHold[r.seq % RING]); // joined mid-press
    }
    const next = Math.min(up, press);
    if (next >= dt) break;
    fly(r, next - t); t = next;
    if (up <= press) letGo(r); else pushDown(r, late);
  }
  fly(r, dt - t);
}

function touchDown(r, y, real, wet) {
  const vy = r.vy, fell = !r.grounded;
  r.y = y; r.vy = 0; r.grounded = true; r.jumped = false; r.airT = 0;
  r.riseT = 0; r.boostEnd = 0;
  if (real) { r.standY = Math.min(y, STREET_Y); if (!express) r.safe = false; }
  if (!fell) return;
  if (vy > 120) {
    r.squash = Math.min(0.24, vy / 3600); r.squashT = SQUASH_TIME;
    if (r === state.runners[0]) emit('land', { x: r.x, y, flooded: wet });
  }
  if (r.buffer > 0) takeOff(r);
}

function settle(r, dt) {
  const lo = Math.min(r.prevX, r.x) - FOOT, hi = r.x + FOOT;
  let best = -1, floor = Infinity;
  const falling = !r.grounded && r.vy >= 0;
  for (let i = 0; i < surfaces; i++) {
    if (hi <= sL[i]) continue;
    const top = sY[i];
    const over = r.x - FOOT < sR[i];
    if (over && top >= r.y - STEP_UP && top < floor) floor = top;
    if (r.grounded) {
      if (over && Math.abs(top - r.y) <= STEP_UP && (best < 0 || top < sY[best])) best = i;
    } else if (falling && lo < sR[i] && r.y >= top && r.prevY <= top + STEP_UP && (best < 0 || top < sY[best])) best = i;
  }
  if (best >= 0) { touchDown(r, sY[best], true, sWet[best] === 1); r.floorY = r.grounded ? r.y : sY[best]; return; }
  r.floorY = floor;
  if (r.safe && floor === Infinity && (r.grounded || falling)) { // running on air: the ground "continues"
    if (r.y > r.standY + 0.01) {
      r.vy = 0; r.grounded = false;
      r.y = r.prevY > r.standY ? Math.max(r.standY, r.prevY - PULL_UP * dt) : r.standY;
    }
    if (Math.abs(r.y - r.standY) <= 0.01) touchDown(r, r.standY, false, false);
    return;
  }
  if (r.grounded) { r.grounded = false; r.vy = 0; r.airT = 0; r.jumped = false; r.buffer = 0; }
}

function gatherSurfaces(lo, hi) {
  surfaces = 0;
  const ps = state.platforms, os = state.obstacles;
  for (let i = 0; i < ps.length && surfaces < SURF; i++) {
    const p = ps[i];
    if (p.x > hi || p.x + p.w < lo) continue;
    sL[surfaces] = p.x; sR[surfaces] = p.x + p.w; sY[surfaces] = p.y; sWet[surfaces++] = p.flooded ? 1 : 0;
  }
  for (let i = 0; i < os.length && surfaces < SURF; i++) {
    const o = os[i];
    if (o.cleared || o.kind !== 'block' || o.x > hi || o.x + o.w < lo) continue;
    sL[surfaces] = o.x; sR[surfaces] = o.x + o.w; sY[surfaces] = o.y - o.h; sWet[surfaces++] = 0;
  }
}

// ---- obstacles ----
function kill(r, why) { r.dead = true; r.why = why; live--; }
function clear(o, dir) { o.cleared = true; o.clearT = 0; o.clearDir = dir; }
function smash(o, bonus) {
  clear(o, 1);
  emit('smash', { type: o.type, x: o.x, y: o.y, w: o.w, h: o.h, bonus });
}
function hitBlock(o) {
  if (express || live >= o.need) { smash(o, o.bonus); return; }
  clear(o, -1);
  const runners = state.runners, roof = o.y - o.h;
  for (let n = 0; n < o.loss; n++) {
    let pick = null, near = Infinity;
    for (let i = 0; i < runners.length; i++) {
      const r = runners[i];
      if (r.dead || r.safe) continue;
      const d = Math.abs(r.x - o.x) + (r.y <= roof + STEP_UP ? 1e4 : 0); // people already over it go last
      if (d < near) { near = d; pick = r; }
    }
    if (!pick) break;
    kill(pick, 'impact');
  }
  emit('impact', { type: o.type, x: o.x, y: o.y, need: o.need });
  emit('popup', { text: 'KULANG! ' + o.need + '+', tone: 'bad', x: o.x + o.w / 2, y: roof - 24 });
}
function hitHazard(o, r) {
  // Level recycles obstacle objects, so the victim counter is tagged with the run and place it belongs to.
  if (o.hitRun !== runId || Math.abs(o.hitX - o.x) > 200) { o.hits = 0; o.hitRun = runId; }
  o.hitX = o.x;
  kill(r, 'hazard');
  if (o.hits++ === 0) emit('hazard', { type: o.type, x: o.x, y: o.y });
  if (o.hits >= o.cap) clear(o, 1);
}
function collide(lo, hi) {
  const os = state.obstacles, runners = state.runners;
  for (let k = 0; k < os.length; k++) {
    const o = os[k];
    if (o.cleared || o.x > hi || o.x + o.w < lo) continue;
    const block = o.kind === 'block';
    const inset = block ? 0 : HAZARD_INSET;
    const left = o.x + inset - HALF, right = o.x + o.w - inset + HALF;
    const top = o.y - o.h + (block ? STEP_UP : 0);
    for (let i = 0; i < runners.length && !o.cleared; i++) {
      const r = runners[i];
      if (r.dead || r.x <= left || r.x >= right || r.y <= top) continue;
      // Feet well under the base means still coming up from the tier below, behind the scenery.
      if (r.y - BODY_H >= o.y || r.y > o.y + STEP_UP) continue;
      if (express) { smash(o, block ? o.bonus : 0); continue; }
      if (r.safe) continue;
      if (block) hitBlock(o); else hitHazard(o, r);
    }
  }
}

// ---- losses ----
function throwBody(r) {
  const b = bodies[nextBody]; nextBody = (nextBody + 1) % bodies.length;
  b.on = true; b.x = r.x; b.y = r.y; b.look = r.look; b.t = 0; b.rot = 0;
  b.vx = state.speed * 0.25 - r.jitter * 110;
  b.vy = -470 - Math.abs(r.jitter) * 190;
  b.spin = (r.id & 1 ? 1 : -1) * (6 + Math.abs(r.jitter) * 5);
}
const gone = []; // reused
function buryTheLost() {
  const runners = state.runners;
  let n = 0;
  gone.length = 0;
  for (let i = 0; i < runners.length; i++) {
    const r = runners[i];
    if (r.dead) gone.push(r); else runners[n++] = r;
  }
  if (!gone.length) return;
  runners.length = n;
  state.crowdCount = n; live = n;
  for (let i = 0; i < gone.length; i++) {
    const r = gone[i];
    leaveBehind(1);
    if (r.why !== 'fall') throwBody(r);
    if (!lossN) lossAge = 0;
    lossN++; lossQuiet = 0; lossX = r.x; lossY = Math.min(r.y, STREET_Y) - BODY_H - 14;
    emit('lost', { x: r.x, y: r.y, reason: r.why });
  }
  emit('crowd', { count: n, delta: -gone.length });
  gone.length = 0;
}
function tellLosses(dt) { // one popup for a burst of losses
  if (!lossN) return;
  lossQuiet += dt; lossAge += dt;
  if (lossQuiet < 0.16 && lossAge < 0.5) return;
  emit('popup', { text: '-' + lossN, tone: 'bad', x: lossX, y: lossY });
  lossN = 0;
}
function moveBodies(dt) {
  for (let i = 0; i < bodies.length; i++) {
    const b = bodies[i];
    if (!b.on) continue;
    b.x += b.vx * dt;
    b.y += b.vy * dt + GRAVITY * 0.6 * dt * dt / 2;
    b.vy += GRAVITY * 0.6 * dt;
    b.rot += b.spin * dt; b.t += dt;
    if (b.y > DEATH_Y + 80 || b.t > 3) b.on = false;
  }
}

export function updateCrowd(dt) {
  const runners = state.runners;
  const dist = state.scrollX - lastScroll;
  lastScroll = state.scrollX;
  moveBodies(dt);
  if (!runners.length || dt <= 0) return;
  busy = true;
  const menu = state.mode === MODE.MENU;
  express = state.power.type === 'express';
  gliding = state.power.type === 'glide';
  if (down) pressHold[(presses - 1) % RING] += dt;

  const front = state.scrollX + ANCHOR_X;
  const count = runners.length;
  live = count;
  const gap = count > 1 ? Math.min(HORDE_SPACING, HORDE_SPREAD / (count - 1)) : 0;
  const cadence = Math.min(4.2, Math.max(1.1, state.speed / 125));
  const back = state.speed * EASE_BACK;

  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < count; i++) {
    const r = runners[i];
    const slot = i === 0 ? 0 : Math.min(HORDE_SPREAD, i * gap + r.jitter * gap * 0.3);
    const v = (slot - r.off) * EASE;
    r.off += (v > 0 ? (r.grounded ? Math.min(v, back) : 0) : Math.max(v, r.grounded ? -EASE_FWD : -EASE_FWD_AIR)) * dt;
    r.prevX = r.x; r.prevY = r.y;
    r.x = front - r.off;
    if (express || menu) r.safe = true;
    if (r.prevX < lo) lo = r.prevX;
    if (r.x < lo) lo = r.x;
    if (r.x > hi) hi = r.x;
  }
  // The wave starts at the first commuter who can still answer. Whoever is already dropping into a pit is skipped,
  // so a late press costs the front few and the rest still jump.
  lead = Math.max(0, runners[0].off);
  for (let i = 0; i < count; i++) {
    const r = runners[i];
    if (!r.grounded && !r.safe && r.floorY === Infinity && r.vy > 0 && r.y > r.standY + STEP_UP) continue;
    lead = Math.max(0, r.off); break;
  }
  gatherSurfaces(lo - 40, hi + 40);

  for (let i = 0; i < count; i++) {
    const r = runners[i];
    act(r, dt, dist);
    settle(r, dt);
    if (r.y > DEATH_Y && !r.safe) kill(r, 'fall');
    r.phase += dt * cadence * r.pace;
    if (r.phase >= 1) r.phase -= 1;
    if (r.squashT > 0) r.squashT -= dt;
  }
  if (!menu) collide(lo - 40, hi + 40);
  buryTheLost();
  busy = false;
  if (arrivals.length) {
    for (let i = 0; i < arrivals.length; i += 3) join(arrivals[i], arrivals[i + 1], arrivals[i + 2]);
    arrivals.length = 0;
  }
  tellLosses(dt);
  if (!runners.length && !empty) { empty = true; emit('crowd:empty'); }
}

// ---- drawing ----
const LANE_ORDER = HORDE_LANES.map((_, i) => i).sort((a, b) => HORDE_LANES[a] - HORDE_LANES[b]); // back lane first
const TAU = Math.PI * 2;

function drawStreaks(ctx, sx) {
  const runners = state.runners;
  const tail = runners[runners.length - 1];
  ctx.fillStyle = '#ffb545';
  for (let i = 0; i < 12; i++) {
    const f = (state.time * (2.1 + (i % 4) * 0.45) + i * 0.37) % 1;
    const len = 70 + (i * 47) % 90;
    const r = runners[(i * 5) % runners.length];
    ctx.globalAlpha = 0.6 * (1 - f);
    ctx.fillRect(tail.x - sx + 16 - len - f * 90, r.y - 8 - (i * 17) % 50, len, 2 + (i % 3));
  }
  ctx.globalAlpha = 1;
}

export function drawCrowd(ctx) {
  const runners = state.runners, sx = state.scrollX, n = runners.length;
  if (n && state.power.type === 'express') drawStreaks(ctx, sx);

  ctx.fillStyle = 'rgba(20,14,40,0.34)';
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const r = runners[i];
    if (r.floorY === Infinity) continue;
    const k = Math.max(0.35, 1 - Math.max(0, r.floorY - r.y) / 260);
    const x = r.x - sx, y = r.floorY + HORDE_LANES[r.lane];
    ctx.moveTo(x + 15 * k, y);
    ctx.ellipse(x, y, 15 * k, 3.6 * k, 0, 0, TAU);
  }
  ctx.fill();

  const bouncy = n <= SQUASH_MAX_CROWD && !state.settings.lowFps;
  const glide = state.power.type === 'glide';
  for (let l = 0; l < LANE_ORDER.length; l++) {
    const lane = LANE_ORDER[l], dy = HORDE_LANES[lane];
    for (let i = n - 1; i >= 0; i--) {
      const r = runners[i];
      if (r.lane !== lane) continue;
      const x = r.x - sx, y = r.y + dy;
      let pose = 'run';
      if (!r.grounded) {
        if (r.y > STREET_Y + 30) pose = 'lost';
        else if (glide && r.held) pose = 'glide';
        else pose = r.vy < 0 ? 'jump' : 'fall';
      }
      if (bouncy && r.squashT > 0) {
        const k = r.squash * r.squashT / SQUASH_TIME;
        ctx.save();
        ctx.translate(x, y); ctx.scale(1 + k * 0.8, 1 - k);
        drawCommuter(ctx, r.look, pose, r.phase, 0, 0);
        ctx.restore();
      } else drawCommuter(ctx, r.look, pose, r.phase, x, y);
    }
  }

  for (let i = 0; i < bodies.length; i++) {
    const b = bodies[i];
    if (!b.on) continue;
    ctx.save();
    ctx.translate(b.x - sx, b.y - BODY_H / 2); ctx.rotate(b.rot);
    drawCommuter(ctx, b.look, 'lost', 0, 0, BODY_H / 2);
    ctx.restore();
  }
}
