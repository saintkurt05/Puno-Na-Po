# MRT-2 Rush interface contract

A strict 2D left-to-right crowd runner in the mould of Zombie Tsunami: one button (tap = hop, hold = big jump), a growing horde, tiers, push-through number badges, `?` boxes. NOT a lane runner. Rainy rush hour at MRT-2, Manila. Landscape phones first.

Read `src/config.js`, `src/state.js`, `src/sprites.js`, `src/game.js`, `src/main.js` before writing. They are lead-owned: do NOT edit them; report a needed change instead. Edit only the files you own.

## Rules for every module
- Import ONLY `config.js`, `state.js`, `sprites.js`. Never a sibling system (exception: level.js and world.js have one owner, but still keep them independent). Cross-talk is events and `state`.
- No DOM/window/canvas/audio/localStorage access at import time or in `update*`/`reset*`; Node tests import and step everything. `init*` of level, crowd, entities, world must also run in Node (build offscreen canvases lazily while drawing).
- Vanilla ES modules, no libraries, network, external files or web fonts. No TODOs, no placeholders.
- No allocation in per-frame paths: pool everything; no closures, array/object literals, spread, `filter`/`map` per frame. Cache gradients/strings/static art to offscreen canvases. No `shadowBlur`/`filter` in the frame loop. 60fps on a budget phone.
- Subscribers must not throw. Never `emit` from a draw function. Balance ctx.save/restore.

## Space
Virtual px. y grows DOWN. `screenX = worldX - state.scrollX`. Visible: x `0..state.view.w` (960 at 16:9, about 1170 on phones: never assume 960), y `state.view.top..540` (`top <= 0`; negative on 4:3 screens, so sky must fill from there). The context is already transformed: draw in virtual px at screen x. Platform `y` = walking surface. Entities use `footY`.
The horde's front is at world x `state.scrollX + ANCHOR_X`; followers trail up to HORDE_SPREAD behind.

## Exports
| file | exports |
|---|---|
| crowd.js | `initCrowd() resetCrowd() updateCrowd(dt) drawCrowd(ctx)` |
| input.js | `initInput(stageEl)` |
| world.js | `initWorld() resetWorld() updateWorld(dt) drawBackground(ctx) drawForeground(ctx)` |
| level.js | `initLevel() resetLevel() updateLevel(dt) drawLevel(ctx)`, plus `CHUNKS` and `buildChunk(id, speed, rand)` (pure; returns `{ length, platforms, obstacles, spawns }` with x relative to chunk start) for fairness tests |
| entities.js | `initEntities() resetEntities() updateEntities(dt) drawEntities(ctx) drawPopups(ctx)` |
| audio.js | `initAudio()` (called first; restores mute into state.settings.muted) |
| ui.js | `initUI() updateUI(dt)` (updateUI runs every frame in every mode; touch the DOM only on change) |

Draw order: world background, level (platforms, then obstacles), entities, crowd, world foreground (rain), popups. `step()` in game.js is the update order. MENU also updates level, crowd, world: the level must be endless flat street with no obstacles, spawns or gaps, and one commuter runs. PAUSED updates nothing. GAME_OVER stops rendering.

## Shapes
Platform in `state.platforms` (sorted by x): `{ x, w, y, tier, kind, flooded, seed }`. kind: 'street' 'mrt' 'footbridge'. ALL platforms are one-way: land only when falling through the top; pass from below; no side walls. No platform at some x = a gap.
Obstacle in `state.obstacles`: `{ type, kind, x, w, y, h, need, loss, bonus, cap, cleared, clearT, clearDir, variant }`. `x` = left edge, `y` = surface it stands on, occupies `y-h..y`. Level creates it (values from OBSTACLES), moves/recycles it, draws it, including the badge (`4+`) and the smashed animation driven by `clearT` (seconds since cleared, advanced by level). Crowd sets `cleared = true, clearT = 0, clearDir`.
Runner in `state.runners` (crowd.js, front first): `{ x, y, vy, grounded, look, ... }`, x = WORLD x of body centre, y = foot y. `state.crowdCount` = its length always.

## Events
Input (input.js): `jump:press`, `jump:release` (only while PLAYING and not portrait), `confirm` (Enter/Space when not PLAYING), `key:pause` (P/Esc), `key:mute` (M). Presses that begin on `button, a, [data-ui]` are ignored. A release is always sent on pointercancel, blur, mode change. Multi-touch: only the first pointer counts until it lifts; a new finger while one is held re-presses.
Requests (ui.js to game.js): `request:start`, `request:restart`, `request:pause`, `request:resume`. ui handles `confirm`, `key:pause`, `key:mute`.
`setting:mute` -> bool: emitted by ui after toggling; audio applies, persists and writes state.settings.muted.
Lifecycle (game.js): `mode` {mode, prev}; `run:start`; `run:over` {minutes, peak, left, station, isBest, best}; `station` {index, name, lap}; `view` state.view; `fps:low`.
Level (level.js): `spawn` { kind: 'recruit'|'box', x, y } world x, y = surface below. The payload may be one reused object: copy it at once. `level:surface` (static light under obstacles, for world.js). `traindoor:near` once when an uncleared traindoor comes within about 700px of the horde (audio beeps).
Crowd (crowd.js): `jump` (leader left the ground), `land` {x, y, flooded} (leader only), `crowd` {count, delta} on any change, `lost` {x, y, reason} reason 'fall'|'hazard'|'impact', `smash` {type, x, y, w, h, bonus} pushed through, `impact` {type, x, y, need} not enough people, `hazard` {type, x, y}, `crowd:empty` once, when the last commuter is gone.
Entities (entities.js): `recruit` {x, y, look, reason: 'stranded'|'bonus'|'surge'} asks crowd.js to add ONE runner, entering at world x,y and easing into the horde; `box` {type}; `power:start` {type}, `power:end` {type}. `popup` {text, tone:'good'|'bad'|'info', x, y} world coords: anyone emits, entities draws. crowd.js emits the `-1`, `KULANG! 8+` etc. popups; entities emits `+1`.
Bonus recruits: entities hears `smash` and emits `recruit` `bonus` times with reason 'bonus'.

## Rules
- Horde: each commuter is its own body. Slot i trails the front; spacing compresses so the last is never beyond HORDE_SPREAD. Deterministic slight stagger; HORDE_LANES only shifts drawing. Losing someone makes the rest ease forward (never teleport). Press and release are both replayed for each commuter after `offset / speed * WAVE_FOLLOW`, so the jump rolls front to back and everyone gets the same arc. COYOTE and JUMP_BUFFER per commuter. Use exact kinematics (`y += vy*dt + g*dt*dt/2`, split at the hold boundary) so jumps match `jumpPeak`/`airTime` in config at 30, 60 and 120 fps.
- Landing: falling feet cross a platform top or an uncleared block's roof (or are within STEP_UP of it).
- Block front contact (body overlaps, feet more than STEP_UP below the roof): on the first contact decide for the whole horde: `crowdCount >= need` or express = `smash`; otherwise `impact` and `loss` commuters nearest the front of the block are knocked off, and the block still ends up cleared (shoved aside), so each block is resolved once.
- Hazard contact: that commuter only is lost; after `cap` victims the hazard is cleared. Hazard hitbox is forgiving: inset 6px each side. Express clears hazards harmlessly.
- Foot y beyond DEATH_Y = lost by 'fall'. Lost bodies tumble away visually from a pool; they are not runners. Every loss calls `leaveBehind(1)`; a stranded commuter who scrolls off unrecruited also does (entities).
- glide: while jump is held and falling, vy is limited to GLIDE_VY (per commuter, same wave delay). express: nobody can be lost; commuters also run across gaps as if ground continued at the height they last stood on (never below STREET_Y), and keep that safety after it ends until each touches real ground. surge: `recruits` in a quick stream.
- At MAX_CROWD extra recruits are ignored but still removed from the platform and popped.
- Fairness (level): with `speed` the current unboosted speed, gaps <= `maxGap(speed, rise)`; rises are 0 or one TIER_STEP between consecutive reachable surfaces; blocks/hazards at least `speed * 0.9` px after a landing zone starts and before a gap (at least `speed * 1.0` between separate challenges); every badge block can also be hold-jumped (its roof is runnable). A lone commuter with perfect timing can always survive. First 900px of a run: flat street with 2 or 3 easy recruits. Never two boxes within about 14s of each other. Upper routes are optional rewards (more recruits, boxes) unless the pit under them is stated and reachable. Difficulty rises with `state.runTime`: 4+ from the start, 8+ after about 20s, 12+ after about 45s.
- Crowd economy: about 5 recruits per 10 s for the first 20 s, easing to about 1.3 from 45 s (see ECONOMY in level.js), so every mistake costs something. After 45 s only 8+ and bigger blocks pay a bonus recruit. Badges keep up with it: `need` on a spawned block may exceed the OBSTACLES base (big vehicles 12, 16, 20, 28; train doors 8, 12, 18), with `loss` about a third of `need`. `need` 4 blocks never scale.

## Look
Flat vector cartoon, dark ink outline (PALETTE.ink, about 2.2px) on things that matter for play; background shapes have no outline and stay muted, so the horde always pops. Mood: wet violet-indigo rush hour (purple is the MRT-2 line colour) against amber lamps, yellow tactile paving, white trains with a blue band. The signature image, from a real crush-load video: a white and blue train car with one open door and a solid wall of heads and backpacks pressed into it. That is what `traindoor` must look like.
Signage: purple board, white condensed type. LED departure board: amber on near-black. Font stack (all canvas and CSS text): `Impact, Haettenschweiler, 'HelveticaNeue-CondensedBlack', 'Avenir Next Condensed', 'Roboto Condensed', sans-serif-condensed, 'Arial Narrow', Arial, sans-serif`.
Tone: affectionate Taglish commuter humour in play (`KULANG!`, `SAKAY NA!`, `SIKSIKAN!`); the ending is completely sober, no jokes. No real brand logos. No long dashes in visible text.

## Exact ending line
Filipinos don't deserve this. We deserve better public transportation.
