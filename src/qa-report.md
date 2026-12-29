# QA report: MRT-2 Rush

Date 2026-12-29. Method: Node tests on the real modules, plus the real page in headless Chrome over the DevTools protocol (dispatched touch events, phone, tablet and portrait sizes, CPU throttling). Machine: Apple M4 desktop. **No physical phone was used.**

## Fixes made
| file | problem | fix |
|---|---|---|
| `src/game.js` | When the slow-phone switch lowers the resolution, `resize()` ran after the frame was drawn and wiped the canvas, so one black frame was shown mid run. Confirmed by call order: `draw, size`. | Draw again right after. Order is now `draw, size, draw`. |
| `src/sprites.js` | A resolution change cleared the commuter cache but never warmed it again. This hits the usual phone path: open in portrait, then rotate. Every pose was then painted for the first time during play. | `setSpriteRes` restarts the warm-up. |

No balance, art or layout was changed.

## Checklist
| | check | evidence |
|---|---|---|
| PASS | Imports: only shared modules, no cycles, all names exist, no DOM at import | `qa.test.js` |
| PASS | 15 event types carry finite, complete payloads | `qa.test.js`, checked on every emit in all its runs |
| PASS | Every chunk can be cleared without a loss | Real `crowd.js`, 1, 12 and 48 commuters, speeds 300, 430, 560, 3 seeds; the bot may try up to 12 reaction timings. Joins: `level.test.js` |
| PASS | Express, glide, expiry over a pit, one-way platforms | Existing `crowd.test.js` cases pass; no separate check was added |
| PASS | 15 simulated minutes at 30, 60, 120 fps | No NaN, under 24 platforms and 16 obstacles, camera drift under 0.001 px. Crowd was topped up to keep the run alive |
| PASS | Drawing | 27.9 million canvas calls over six 400 s runs at 3 screen shapes: 0 non-finite arguments, save/restore balanced |
| PASS | Load, tap to start, recruit, `?` box, push through 4+, 8+ and 12+ | 120 s bot run in the page |
| PASS | Last commuter lost with a power active and the button held | `crowd:empty` and `run:over` once each |
| PASS | Exact ending line, stats, fits the screen | Text compared; screenshot checked |
| PASS | Ending cannot be skipped by a tap right after death or by holding Space | Real touch and key events |
| PASS | 20 restarts by touch, 20 more in Node (held button, powers, pause board) | All state reset, DOM did not grow, no audio errors |
| PASS | Portrait guard | Pauses and releases the button, resumes by itself, leaves a player's own pause alone, survives rotation in the countdown |
| PASS | Tab hidden in the countdown | Count stops, pause board returns |
| PASS | Uniform scale and HUD inside the screen | 844x390, 932x430, 568x320, 1024x768, 1400x500, 2560x1080 |
| PASS | Tap 100 px, hold 161 px, touchcancel, mute and pause cause no jump | Real dispatched touches |
| PASS | A second finger presses again and takes over | Real dispatched touches; lifting the first finger is covered by `input.test.js` |
| FIXED | Pause and mute answer a second finger while a jump is held | They relied on `click`, which is not sent for a second touch; `ui.js` now acts on touch down. Real dispatched touch muted the game; guarded in `ui.test.js` |
| PASS | Storage blocked or corrupt | Page plays on, no errors |
| PASS | No leftovers, external URLs, long dashes or outside requests | `qa.test.js` and network log |

## Performance (desktop emulation, not a phone)
Crowd of 48, 1170x540 at dpr 2 (2340x1080 canvas).

| CPU throttle | step + draw, JavaScript only | frame interval p50 / p95 |
|---|---|---|
| none | 0.23 ms mean | 16.7 / 16.7 ms |
| 4x | 0.41 ms mean | 16.7 / 16.7 ms |
| 6x | 0.54 ms mean | 16.7 / 16.8 ms |

- These figures leave out painting, which the M4 GPU did. Throttling does not slow the GPU.
- With GPU canvas off (worst case, software painting) and the slow-phone mode on: 60 fps unthrottled, but only about 20 fps at 4x and 15 fps at 6x. The game is light on script and heavy on pixels.
- One sampled frame: 105 `drawImage` calls, about 9 screens' worth of pixels.
- Canvas memory about 80 MB, not counting the visible canvas; 36 MB of it is 192 commuter sprites.
- Heap grew 0.9 MB in 15 s and garbage collection returned it.

## Not verified
- Frame rate, heat and battery on a real phone, above all a budget Android.
- iOS Safari: audio unlock, ringer switch, notch insets, rotation timing, fullscreen refusal.
- How it sounds. Only state and errors were checked.

## Open notes
- An iPhone in Low Power Mode may cap pages at 30 fps. The slow-phone switch would read that as a struggling phone and lower the sharpness for the rest of the visit.
- Chrome logs an AudioContext autoplay warning on the first touch. Audio does start (state `running`).
- The suite failed 3 of my first 4 runs. Two were `run.test.js` "skill curve", because power-ups were not seeded; I did not capture which test failed the first time. Somebody else edited `run.test.js`, `bot.js` and `level.js` during this audit; since then it has passed every run.
