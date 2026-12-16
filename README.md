# STRIPE: Operation Safe Return

A tiger is loose in Chennai. You can't move it. You can only change what it *wants*.

A single-player real-time tactics game for the desktop browser. One match lasts 180 seconds or less. No backend, no accounts, no external assets.

## Setup

Requires Node.js 18+.

```bash
npm install
npm run dev            # open the URL it prints (usually http://localhost:5173)

npm run build          # production build -> dist/
npm run preview        # serve the production build
npm run build:single   # one self-contained HTML file -> dist-single/index.html
npm test               # engine, balance and ending tests
```

## Controls

| Input | Action |
|---|---|
| `1`–`6` or toolbar | Select an ability |
| Left click on map | Use the selected ability |
| `Q` or right click | Rotate the barricade |
| `Esc` | Deselect / close help |
| `Space` | Pause / resume |
| `R` | Restart instantly |
| `M` | Mute / unmute |
| `H` | How to play |

## Rules

**Win:** the tiger walks into the transport crate on its own. It will only do that with **Trust 70+** and **Fear below 60**, once it is within 8 tiles of the crate.

**Lose** if any of these happens:

1. **Time expired**: the clock reaches 0.
2. **Perimeter breached**: the tiger holds a red CITY tile for 3 seconds.
3. **Panic bolt**: Fear stays at 100 for 4 seconds. Above 75 Fear the tiger panics, and panic feeds itself until you use Vet Calm.
4. **Public safety failure**: residents stay close to the tiger until Civilian Safety reaches 0.

### Tactical abilities

| Key | Ability | Charges | Cooldown | Effect | Risk |
|---|---|---|---|---|---|
| 1 | Drone | 8 | 7 s | Lifts the fog in a wide circle | +6 Fear if the tiger hears it |
| 2 | Floodlight | 6 | 5 s | Makes an area expensive for the tiger to cross | +7 Fear/s inside; panic ignores it |
| 3 | Barricade | 6 | 4 s | Blocks 3 tiles for 24 s (can never seal off the crate) | +10 Fear if placed close |
| 4 | Bait | 5 | 7 s | Lures the tiger; eating gives +26 Trust, -10 Fear | Ignored during panic |
| 5 | Megaphone | 4 | 9 s | Sends residents and press to shelters | +10 Fear if the tiger is near |
| 6 | Vet Calm | 3 | 15 s | -11 Fear/s, +3 Trust/s inside the zone | Scarce, long cooldown |

## Answers to the design questions

**What does the player do, and why does the game need them?**
You are the rescue commander coordinating the drone team, police and vets. Left alone, the tiger walks into the city in about 25 seconds. It can't be pushed or captured by force, so the game needs someone to shape its choices.

**What is the central tension?**
Control costs trust. The fastest ways to stop the tiger (lights, barricades, noise) frighten it, and a frightened tiger won't enter the crate. The safe way (bait) is slow while the clock and the city edge are not.

**How does the game change from the first 30 seconds to the last 30?**

| Phase | Story time | What changes |
|---|---|---|
| The Search | Days 1–3 | Slow tiger, few residents, fear drains by itself. You learn where it is. |
| Monsoon (from 35%) | Days 4–6 | Rain, fallen trees cut routes, more residents outside, faster tiger. |
| Last Night (from 68%) | Days 7–8 | Darker fog, fastest tiger, fear rises by itself, and press crews walk *toward* the tiger for photos. |

**What are the exact win and lose conditions?** See Rules above.

**What can a skilled player do that a beginner can't?**
- Read the cyan dashed line (the tiger's chosen route) and light the path *before* it reaches an exit.
- Chain baits so each one also moves the tiger closer to the crate.
- Track footprints and growls to save drone charges.
- Spend Vet Calm before 75 Fear, not after.
- Megaphone the press the moment they arrive.

## The core mechanic: Fear–Trust–Route Engine

The tiger has no script. Several times a second it:

1. **Picks a goal**: the crate (if trusting, calm and in range), else the cheapest bait it can smell, else the cheapest city exit. When panicking it ignores bait.
2. **Prices every tile** by how it feels: forest is cheap, roads are exposed, floodlights are very expensive (unless it is panicking), residents add cost, barricades are impassable.
3. **Runs weighted A\*** over that price map. If the goal is unreachable, it takes the path to the closest reachable tile, so it cannot lock up.

Every player ability works by changing an input to one of those three steps.

## Scoring (1000 points)

| Component | Max |
|---|---|
| Safe rescue | 400 |
| Time remaining | 200 |
| Civilian safety | 200 |
| Tiger kept calm (average Fear) | 120 |
| Resources saved | 80 |

A failed mission scores only Civilian safety (up to 100) and Trust earned (up to 150). Ranks: **S** 850+, **A** 720+, **B** 600+, **C** 400+, **D** below 400.

## Architecture

```
src/
  game/      Pure TypeScript simulation. No React, no DOM.
    config.ts    every balancing value
    types.ts     state interfaces
    map.ts       the 28x18 map
    astar.ts     weighted A*
    engine.ts    tiger, civilians, abilities, phases, win/lose
    scoring.ts   score, rank, end-screen copy
    rng.ts       seeded random numbers (fixed seed for Live Demo)
  render/    Canvas renderer. Reads game state, draws it, changes nothing.
  audio/     Web Audio synthesised sound effects.
  ui/        React: menu, dashboard, tutorial, instructions, end screen.
tests/       Vitest tests run against the real engine.
```

The simulation runs on a fixed 60 Hz step fed by frame delta time, so it behaves the same on 30 Hz and 144 Hz displays. React owns exactly one `requestAnimationFrame` loop per match and cancels it on restart or exit. The HUD re-renders about 10 times a second; the canvas draws every frame.

## Live demo instructions (2 minutes)

Use **Live Demo** mode: 90 seconds, same map, same tiger start, same residents every time. Outcomes are never forced. Play one match before you go on stage so the 15-second tutorial is already out of the way.

| Time | Do | Say |
|---|---|---|
| 0:00 | Show the menu | "In Chennai a tiger escaped, and it took eight days to bring it home. I compressed those eight days into ninety seconds." |
| 0:15 | Click **Live Demo**, Skip the tutorial, press `1`, click the middle forest | "It's hidden. I send a drone. There it is, and that blue line is what it's thinking of doing." |
| 0:30 | Press `4`, drop bait 3–4 tiles to its left | "I can't move it. I can only change what it wants. Food builds trust." |
| 0:45 | When it has eaten, drop the next bait closer to the crate. Repeat. | "Every bait does two jobs: raises trust, and walks it closer to home." |
| 1:05 | Trust passes 70, crate turns green, lure it into the green ring | "Now it trusts us and it's calm, so the crate unlocks. I don't capture it. It chooses to walk in." |
| 1:25 | Win screen: show rank | "Rank and score. You can also lose four ways: too slow, it reaches the city, it panics, or the public gets hurt." |
| 1:40 | Press `R`, drop 2–3 floodlights right on the tiger, don't use Calm | "This is what happens if I try to control it by force." (Fear climbs, it panics.) "The central rule of the game: control costs trust." |
| 2:00 | Done | |

If something goes wrong on stage, press `R`. A new match starts instantly.
