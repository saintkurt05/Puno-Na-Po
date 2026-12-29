<div align="center">

# Puno Na Po

**A one-thumb crowd runner through a rainy rush hour in Manila, where the only way onto the train is to bring enough people to push.**

![JavaScript](https://img.shields.io/badge/JavaScript-no_libraries-FFCF2E)
![Canvas](https://img.shields.io/badge/Canvas-2D-7B3FB5)
![Tests](https://img.shields.io/badge/tests-100_passing-12915A)
![License](https://img.shields.io/badge/license-MIT-D8262F)

[**Play it in your browser**](https://saintkurt05.github.io/Puno-Na-Po/) · [Run it](#run-it) · [How to play](#how-to-play) · [How it works](#how-it-works) · [Tests](#tests)

<img src="docs/demo.webp" alt="A crowd of commuters runs along an MRT-2 platform in the rain, grabs a mystery box and smashes through what is in the way" width="640">

</div>

*Puno na po* means "it's full", which is what you hear when there's no more room on the train.

You start as one commuter. Every stranded person you touch joins the run, and the whole crowd jumps with you, over gaps, floods and open manholes. Packed train doors only open if there are enough of you: `8+` means eight people. You lose them one at a time, and when nobody is left, the game stops joking.

| Start | Packed door, `8+` | Footbridge |
| :---: | :---: | :---: |
| <img src="docs/menu.png" alt="Start screen with an MRT-2 station sign reading Puno Na Po and an LED board reading next train 47 mins" width="280"> | <img src="docs/door.png" alt="Twelve commuters jump onto a platform toward a train door crammed with people, marked 8 plus" width="280"> | <img src="docs/footbridge.png" alt="A crowd of 47 streams up onto a footbridge above a barrier and a live cable" width="280"> |
| **Jeepney, pushed through** | **Umbrella Glide** | **The ending** |
| <img src="docs/smash.png" alt="Twenty-three commuters knock a Cubao jeepney out of the way" width="280"> | <img src="docs/glide.png" alt="Ten commuters float under coloured umbrellas above a flooded street with an open manhole" width="280"> | <img src="docs/ending.png" alt="White text on black: Filipinos don't deserve this. We deserve better public transportation." width="280"> |

## Run it

The quickest way is the [live version](https://saintkurt05.github.io/Puno-Na-Po/). On a phone, turn it sideways.

To run your own copy, there is nothing to install or build. You need Python 3, or any other static file server.

```sh
git clone https://github.com/saintkurt05/Puno-Na-Po.git
cd Puno-Na-Po
python3 -m http.server 8000
```

Open `http://localhost:8000`. To play on a phone, join the same Wi-Fi and open `http://YOUR-COMPUTER-IP:8000`.

Opening `index.html` by double-clicking won't work, because browsers block JavaScript modules on local files.

## How to play

| Move | Phone | Keyboard |
| --- | --- | --- |
| Hop | Tap | Space, ↑ or W |
| Big jump | Hold | Hold the same key |
| Pause | Pause button | P or Esc |
| Mute | Sound button | M |

- **Recruit** stranded commuters by running into them.
- **Push through** a numbered obstacle when its badge is green. If it's red, you don't have enough people, so jump over it or run along its roof.
- **Fall or get hit** and you lose only the people it happened to. Jump late and the front few go, but the rest still make it.

| Obstacle | People needed |
| --- | --- |
| Turnstiles, tricycles | `4+` |
| Packed train doors | `8+`, up to `18+` later |
| Jeepneys, buses | `12+`, up to `28+` later |

| `?` box | What it does |
| --- | --- |
| Umbrella Glide | Hold to float the whole crowd down slowly |
| Beep Card Express | A burst of speed that smashes everything and runs across gaps |
| Rush Hour Surge | Sends in extra commuters |

## Features

- **All 13 stations from Recto to Antipolo,** then the route loops.
- **Three levels to run on:** flooded streets, station platforms and footbridges.
- **A crowd of up to 48,** where every commuter runs, jumps and falls on their own.
- **No image or audio files in the game.** The city, the people and the rain are drawn in code, and the sound is synthesized with Web Audio.
- **Made for phones held sideways.** One thumb, notch-safe spacing, a reminder to rotate, and lower detail when a phone struggles.

## How it works

Each part of the game owns its own files. They never import each other: they share one state object and talk through events.

```mermaid
flowchart LR
    I[input.js<br>tap and hold] --> B{{state.js<br>shared state and events}}
    G[game.js<br>loop, clock, camera] --> B
    L[level.js<br>platforms and obstacles] --> B
    B --> C[crowd.js<br>every commuter's physics]
    B --> E[entities.js<br>recruits and ? boxes]
    B --> W[world.js<br>city, trains, rain]
    B --> A[audio.js<br>rain and effects]
    B --> U[ui.js<br>HUD, menus, ending]

    classDef gold fill:#FFCF2E,stroke:#C98A10,color:#1A1630
    classDef purple fill:#7B3FB5,stroke:#4D2380,color:#fff
    classDef red fill:#D8262F,stroke:#8A1A19,color:#fff
    class B gold
    class C red
    class I,G,L,E,W,A,U purple
```

**The jump is a wave.** A tap reaches the person in front first, then rolls back through the crowd, so everyone leaves the ground from nearly the same spot.

**Every gap can be cleared.** The level generator sizes gaps and steps with the same jump maths the crowd uses, and leaves time to react between obstacles.

Speed, jump and crowd settings are in [`src/config.js`](src/config.js), and the difficulty is `ECONOMY` in [`src/level.js`](src/level.js). The rules between modules are in [`CONTRACT.md`](CONTRACT.md).

## Tests

```sh
npm test
```

You need a recent version of Node.js, and there are no packages to install. The 100 tests cover physics, levels, menus and sound. Bots at three skill levels play full runs to keep the difficulty honest, and a separate search checks that a lone commuter can survive five minutes of generated level.

The tests run on a computer, not on real phones. [`src/qa-report.md`](src/qa-report.md) lists what was checked and what wasn't.

## Credits

Designed by Kurt Encarnacion and built with [Claude Code](https://claude.com/claude-code). It's a companion to [Taft Rush](https://github.com/saintkurt05/Taft-Rush).

This is a fan-made commentary on the daily commute, inspired by *Zombie Tsunami*. It isn't affiliated with Mobigame, the LRTA or the DOTr.

## License

[MIT](LICENSE)
