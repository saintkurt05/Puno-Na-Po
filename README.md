# MRT-2 Rush

A landscape, one-thumb crowd runner in the style of Zombie Tsunami, set in a rainy rush hour at MRT-2, Manila. You start as one commuter. You end when nobody is left.

No build step, no libraries, no image or sound files. Everything is drawn on a 2D canvas and synthesized with Web Audio.

[**Play it in your browser**](https://saintkurt05.github.io/MRT-2-Rush/) (on a phone, turn it sideways)

## Run it

```sh
python3 -m http.server 8000
```

Open `http://localhost:8000`. To play on a phone, join the same Wi-Fi and open `http://YOUR-COMPUTER-IP:8000`, then turn the phone sideways. Double-clicking `index.html` does not work, because browsers block JavaScript modules on local files.

## Play

| Action | Phone | Keyboard |
| --- | --- | --- |
| Hop | Tap | Space, ↑ or W |
| Big jump | Hold | Hold the same key |
| Pause / mute | Top right buttons | P or Esc / M |

- Touch stranded commuters to add them to your crowd.
- A numbered badge (`4+`, `8+`, `12+` and up) is how many people it takes to push through. Green means you have enough. Red means you lose people, so jump over it. You can also run along the roof.
- Gaps, live cables, open manholes and barriers take only the people who touch them.
- `?` boxes: **Umbrella Glide** (hold to float), **Beep Card Express** (fast, smashes everything, crosses gaps), **Rush Hour Surge** (extra commuters).

## Files

| File | Job |
| --- | --- |
| `index.html`, `styles.css`, `src/ui.js` | Page, HUD, menus, portrait guard, ending |
| `src/config.js` | Constants and jump maths |
| `src/state.js` | Game state and event bus |
| `src/game.js`, `src/main.js` | Loop, modes, scaling, camera shake, start-up |
| `src/sprites.js` | The commuters |
| `src/crowd.js`, `src/input.js` | Horde physics, touch and keyboard |
| `src/level.js`, `src/world.js` | Level generator and obstacles, city, trains and rain |
| `src/entities.js`, `src/audio.js` | Recruits, `?` boxes and popups, sound |

The interface between modules is in [CONTRACT.md](CONTRACT.md). The audit is in [src/qa-report.md](src/qa-report.md).

## Test

```sh
npm test
```

Needs Node 22 or newer. `tests/bot.js` plays whole runs at three skill levels to keep the difficulty honest.

## Tune

- Jump, speed, crowd size: `src/config.js`
- Recruit supply and difficulty: `ECONOMY` in `src/level.js`
