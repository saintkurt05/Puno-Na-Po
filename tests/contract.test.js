import test from 'node:test';
import assert from 'node:assert/strict';
import { airTime, jumpPeak, maxGap, HOLD_MAX, TAP_MIN, TIER_STEP, OBSTACLES, speedAt } from '../src/config.js';
test('jump maths fits the world', () => {
  assert.ok(jumpPeak(HOLD_MAX) > TIER_STEP + 40);
  for (const k in OBSTACLES) { const o = OBSTACLES[k];
    if (o.kind === 'block') assert.ok(jumpPeak(HOLD_MAX) > o.h + 25, k); else assert.ok(jumpPeak(TAP_MIN) > o.h + 20, k); }
  for (const s of [speedAt(0), speedAt(60), speedAt(600)]) { assert.ok(maxGap(s, 0) > 100); assert.ok(maxGap(s, TIER_STEP) > 60);
    for (const k in OBSTACLES) if (OBSTACLES[k].kind === 'hazard') assert.ok(airTime(TAP_MIN) * s > OBSTACLES[k].w + 40, k); }
});
