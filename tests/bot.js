// A player for tests and screenshots. Sees only what a person sees, presses only the one button.
// makeBot({ react, slip }): react = seconds before danger that it jumps, slip = chance of mistiming a jump.
import { ANCHOR_X, JUMP_V, HOLD_GRAVITY, GRAVITY, DEATH_Y, STEP_UP, STREET_Y } from '../src/config.js';
import { state, emit, on } from '../src/state.js';

const boxes = []; // it sees ? boxes and jumps for them when that is safe
on('spawn', (e) => { if (e.kind === 'box') { boxes.push(e.x, e.y); if (boxes.length > 8) boxes.splice(0, 2); } });
on('run:start', () => { boxes.length = 0; });

const HOLDS = [0.06, 0.16, 0.26, 0.36];
function ride(x, y, hold, horizon) {
  const dt = 1 / 60, v = state.speed; let vy = hold ? -JUMP_V : 0, air = hold > 0, t = 0, left = -1; // left = when it last ran off an edge: that is the moment a player reacts to
  while (t < horizon) {
    const x2 = x + v * dt; let y2 = y;
    if (air) { const g = vy < 0 && t < hold ? HOLD_GRAVITY : GRAVITY; y2 = y + vy * dt + g * dt * dt / 2; vy += g * dt; }
    let ground = Infinity;
    for (const p of state.platforms) if (x2 >= p.x && x2 <= p.x + p.w && p.y >= y - STEP_UP && (!air || (vy > 0 && y2 >= p.y))) ground = Math.min(ground, p.y);
    for (const o of state.obstacles) {
      if (o.cleared || x2 + 10 < o.x || x2 - 10 > o.x + o.w) continue;
      const roof = o.y - o.h;
      if (o.kind === 'block') {
        if (vy >= 0 && y <= roof + STEP_UP && (!air || y2 >= roof)) ground = Math.min(ground, roof);
        else if (y2 > roof + STEP_UP && y2 - 50 < o.y && y2 < o.y + 16 && state.crowdCount < o.need) return t;
      } else if (y2 > roof && y2 < o.y + 16) return t;
    }
    if (ground < Infinity) { y2 = ground; vy = 0; air = false; left = -1; } else { if (!air) left = t; air = true; }
    if (y2 > STREET_Y + 60 || y2 > DEATH_Y) return left >= 0 ? left : t;
    x = x2; y = y2; t += dt;
  }
  return horizon;
}
export function makeBot({ react = 0.16, slip = 0, rand = Math.random } = {}) {
  let held = 0, late = 0;
  return function update(dt) {
    if (held > 0) { held -= dt; if (held <= 0) emit('jump:release'); return; }
    if (late > 0) { late -= dt; return; }
    const lead = state.runners.find((r) => r.grounded || r.jumped || r.floorY < Infinity); // whoever is in front and not already falling into a pit
    if (!lead || !lead.grounded) return;
    for (let i = 0; i < boxes.length; i += 2) {
      const d = boxes[i] - lead.x;
      if (Math.abs(boxes[i + 1] - lead.y) < 20 && d > 0 && d < state.speed * 0.24 && ride(lead.x, lead.y, 0.12, 1.4) >= 1.2) {
        boxes.splice(i, 2); emit('jump:press'); held = 0.12; return;
      }
    }
    if (ride(lead.x, lead.y, 0, 1) > react) return;
    if (rand() < slip / 2) { late = 0.2; return; } // hesitates
    let best = 0, bestT = -1;
    for (const h of HOLDS) { const t = ride(lead.x, lead.y, h, 2); if (t > bestT + 0.02) { bestT = t; best = h; } }
    if (rand() < slip) best = HOLDS[(rand() * HOLDS.length) | 0];
    emit('jump:press'); held = best;
  };
}
