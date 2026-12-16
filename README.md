# STRIPE 2.0 — Operation Safe Return

> *"You cannot command nature. You can only change its choices."*  
> **Central Gameplay Tension:** *Control costs trust.*

A single-player real-time wildlife emergency tactics game for desktop browsers. Coordinate drones, floodlights, barricades, bait, police megaphones, and veterinary teams across an eight-day (180 s) operation in peri-urban Chennai to guide an autonomous tiger safely into a transport enclosure without force or harm.

---

## Setup & Builds

Requires Node.js 18+. Zero backend, zero external assets, 100% offline capable.

```bash
npm install
npm run dev            # local dev server (http://localhost:5173)
npm test               # full Vitest suite (46 tests + 150+ seeded simulations)
npm run build          # production build -> dist/
npm run build:single   # offline self-contained HTML -> dist-single/index.html (274.57 kB)
npm run preview        # preview production build
```

---

## Game Modes

| Mode | Duration | Description |
|---|---|---|
| **Standard Operation** | 180 s | Full 8-day dynamic escalation across Daylight, Monsoon, and Last Night. |
| **Judge Challenge** (`demo`) | 90 s | Fixed balanced seed (`20261216`) for reproducible live evaluation. Same real mechanics, zero scripted outcomes. |
| **Monsoon Crisis** (`crisis`) | 150 s | Higher baseline Fear, faster tiger movement, and tighter Vet Calm charges (2 instead of 3). |

A **15-second Interactive Practice Drill** runs in an isolated sandbox before the first official match (and is skippable anytime via `Esc` or *Skip Drill*) without consuming a millisecond of the official match clock.

---

## Controls

| Input | Action |
|---|---|
| `1`–`6` or footer buttons | Select tactical ability (Drone, Floodlight, Barricade, Bait, Megaphone, Vet Calm) |
| Hover over map | Preview **Tactical Foresight** (predicted corridor, Fear/Trust Δ, civilian risk, confidence) |
| Left click on map | Deploy selected ability |
| `Q` or right click | Rotate Barricade orientation (vertical / horizontal) |
| `Esc` | Deselect ability / close manual / skip practice drill |
| `Space` | Tactical pause (competition wall-clock deadline continues running) |
| `R` | Instant restart |
| `M` | Mute / unmute procedural Web Audio |
| `H` | Open Field Manual |

---

## Rules & Abilities

- **Win:** STRIPE walks into the green **CRATE** (`x=2, y=9`) on its own. The enclosure unlocks only when **Trust ≥ 70** and **Fear < 60** within **9 tiles** of the crate.
- **Lose:**
  1. **Time Expired:** Monotonic wall-clock deadline reaches `0:00`.
  2. **Perimeter Breached:** Tiger holds a red `CITY` boundary tile for `3s`.
  3. **Panic Bolt:** Fear remains at `100` for `4s`.
  4. **Public Safety Failure:** Residents or press crews remain within `1.9` tiles of the tiger until Civilian Safety reaches `0%`.

| Key | Ability | Charges | Cooldown | Tactical Role | Tradeoff |
|---|---|---|---|---|---|
| `1` | Drone | 8 | 6 s | Lifts fog & refreshes Tactical Foresight | Rotor noise adds `+5` Fear if close |
| `2` | Floodlight | 6 | 5 s | High-cost barrier that steers tiger around | `+7` Fear/s & `-2` Trust/s inside; ignored in panic |
| `3` | Barricade | 6 | 4 s | Blocks 3 tiles for 24 s (cannot seal crate) | `+9` Fear if placed within 4 tiles |
| `4` | Bait | 6 | 7 s | Lures tiger inland; `+26` Trust, `-10` Fear when fresh | Ignored in panic; diminished Trust (`+10`) if satiated |
| `5` | Megaphone | 4 | 8 s | Evacuates residents & press to shelters | `+9` Fear if tiger is within 6 tiles |
| `6` | Vet Calm | 3 (2 Crisis) | 14 s | `-12` Fear/s & `+3.5` Trust/s inside zone | Scarce charges, long recharge |

---

## Original Mechanics

### 1. Explainable Utility-Based Animal Intelligence (`src/game/brain.ts`)
*(Note: This is a fictional tactical simulation model designed for readable strategy, not a scientific model of real-world tiger psychology.)*

Rather than following a rigid 3-branch script, the tiger continuously evaluates seven competing intentions using game state, weather, satiation, and short-term spatial memory:
- `explore` — prowls low-disturbance forest cover
- `seek_shelter` — moves toward dense canopy during Monsoon rain or after feeding
- `follow_food` — tracks bait scent (suppressed by temporary `satiation` after eating)
- `avoid_threats` — retreats from floodlights, noise, and crowds
- `escape_city` — drifts toward city perimeter exits when neglected, stressed, or near edges
- `accept_rescue` — walks voluntarily into the open Rescue Crate when calm & trusting
- `panic` — erratic high-speed bolt when Fear crosses `75` (with hysteresis down to `63` to prevent oscillation)

Repeated interventions (floodlights, drones, barricades, megaphones) deposit decaying **environmental disturbance memory** across the 28×18 grid, making heavily harassed sectors temporarily less attractive. Every decision publishes a concise explanation and top drivers to the **Behavioural Intel** HUD panel.

### 2. Signature Feature: Tactical Foresight Engine (`src/game/foresight.ts`)
Selecting an ability and hovering over the map computes a **read-only forward projection** from actual simulation mechanics without mutating state, consuming charges, or advancing the seeded RNG:
- Displays **predicted tiger corridor** (visually distinct amber/pink dotted ribbon vs. observed cyan route), **Fear Δ**, **Trust Δ**, **Civilian Exposure Risk**, **Primary & Alternative Intentions**, and **Confidence %**.
- **Strict Fog-of-War Integrity:** When the tiger is hidden in fog, Foresight never leaks its true hidden position; instead it degrades smoothly to stale last-known telemetry or coarse acoustic growl pings (`Low` confidence), prompting players to scan with a Drone. Confidence also drops during panic or storm drone interference.

### 3. Fair Dynamic Emergency Director (`src/game/events.ts`)
After an opening 20% grace period (and stopping 12s before match end), a seeded event director introduces telegraphed emergencies with 4s map warnings:
- Monsoon Squall Damage, Fallen Trees (verified never to seal rescue or exit routes), Civilian Gatherings, Press Crew Arrivals, Drone Signal Interference, Temporary Power Failure, and Conflicting Unverified Sightings—plus occasional paired simultaneous emergencies in mid/late phases.

---

## Answers to the Five Competition Design Questions

1. **What does the player do, and why does the game need them?**  
   You are the wildlife rescue commander coordinating drones, police, and veterinary teams. Left alone, the tiger wanders out of the forest into Chennai within ~42 seconds. Because force panics the animal and breaks trust, the game needs a commander who shapes choices rather than forcing movement.
2. **What is the central tension?**  
   *Control costs trust.* Floodlights, close barricades, and megaphones stop an immediate city breach but spike Fear and erode Trust; Bait and Vet Calm build Trust safely but require time, spacing (due to satiation), and clear corridors.
3. **How does the game change from the first 30 seconds to the last 30?**  
   - **Days 1–3 (The Search):** Daylight, slow tiger, natural Fear decay, no random emergencies—learn location and pace initial bait.  
   - **Days 4–6 (Monsoon):** Rain drives the tiger toward canopy shelter, fallen trees reshape routes, civilians step out, and paired emergencies test prioritization.  
   - **Days 7–8 (Last Night):** Darkness narrows fog contrast, Fear drifts upward passively, tiger moves faster, and press crews walk toward the tiger for photos.
4. **What are the exact win and lose conditions?**  
   See *Rules & Abilities* above. All 5 outcomes (`rescued`, `timeout`, `escaped`, `meltdown`, `civilians`) are organically reachable via standard player actions.
5. **What can a skilled player do that a beginner can't?**  
   - Use **Tactical Foresight** to preview Fear/Trust tradeoffs and place Floodlights 2–3 tiles *ahead* of an exit route instead of blinding the tiger directly.  
   - Space Baits beyond the satiation window (`~14–18s`) while using Barricades and Vet Calm to hold Trust gains at `+26` per bait instead of `+10`.  
   - Verify conflicting phone sightings with Drone or footprints before wasting resources.  
   - Clear Press Crews with Megaphone *before* they collide with the tiger's predicted corridor.

---

## Architecture

```
src/
  game/
    types.ts      Core interfaces (state, AI decisions, foresight, emergencies, telemetry)
    config.ts     Centralized balancing constants
    map.ts        28x18 Chennai forest/village grid, spawns, crate
    rng.ts        Mulberry32 deterministic seeded PRNG
    astar.ts      Weighted A* with partial-path fallback
    brain.ts      Explainable utility-based tiger AI + disturbance memory + hysteresis
    foresight.ts  Read-only Tactical Foresight predictor respecting fog of war
    events.ts     Fair dynamic emergency director with warnings & reachability checks
    engine.ts     Pure TS fixed-60Hz simulation + telemetry/replay recorder + forceTimeout
    scoring.ts    1000-point scoring + automated telemetry debrief analysis
  render/
    renderer.ts   2.5D procedural Canvas renderer (daylight/monsoon/night, thermal drone, tiger poses)
  audio/
    sfx.ts        Offline Web Audio synthesizer (ambience, rain, thunder, heartbeat, countdown, cues)
  ui/
    App.tsx       State router (Menu -> Pre-match Practice Sandbox -> Official Match)
    Menu.tsx      Mode selector & pitch
    Tutorial.tsx  Interactive 15s practice sandbox isolated from official match clock
    GameScreen.tsx Command-centre HUD, monotonic wall-clock deadline, throttled Foresight
    EndScreen.tsx Mission debrief, SVG Fear/Trust chart, 8s compressed telemetry replay
    Instructions.tsx Field manual modal
tests/
  engine.test.ts    38 unit/integration tests (abilities, AI states, Foresight isolation, deadline, telemetry)
  reachable.test.ts 4 end-state reachability tests via public API
  balance.test.ts   150+ seeded match simulations (omniscient & human-info-only bots)
```

---

## Actual Test & Build Results

Executed after final implementation (`npm test && npm run build && npm run build:single`):

- **TypeScript (`tsc --noEmit`):** 0 errors.
- **Vitest (`npm test`):** **3 test files, 46/46 tests passed** in 47.24s:
  - `tests/engine.test.ts`: **38/38 passed** (pathfinding, all 6 abilities, satiation & diminishing repeat trust, disturbance memory, all behavioural states & panic hysteresis, Foresight state/RNG isolation & uncertainty degradation, seed determinism, emergency grace/cutoff, `forceTimeout()` deadline compliance, telemetry/replay capture, restart cleanliness).
  - `tests/reachable.test.ts`: **4/4 passed** (`escaped`, `meltdown` in 11.5s, `timeout` in 90.0s, `civilians` in 76.0s at 0% safety).
  - `tests/balance.test.ts`: **4/4 passed**:
    - **Judge Challenge (`demo`):** Omniscient bot rescued in `49.8s` (879 pts, Rank S); Human-info-only bot rescued in `72.3s` (752 pts, Rank A).
    - **100 Seeded Standard Matches (Omniscient Bot):** `92 rescued, 8 escaped` (92% win rate), avg win time **`75.5s`**, avg baits **`3.00`**.
    - **50 Seeded Standard Matches (Human-Info-Only Bot):** `47 rescued, 3 escaped` (94% win rate), avg win time **`70.0s`**.
    - **Idle Policy (30 Standard seeds + Demo):** `30/30 escaped` in Standard; `escaped` in `42.5s` in Demo.
- **Production Build (`npm run build`):** `dist/index.html` (0.45 kB), `dist/assets/index-tZ_7MB2s.css` (15.61 kB), `dist/assets/index-CWyZQxHK.js` (258.57 kB, 85.30 kB gzip).
- **Offline Single-File Build (`npm run build:single`):** `dist-single/index.html` (**274.57 kB**, 89.34 kB gzip).

---

## Live Demo & Judge Challenge Instructions

### Reliable Judge Challenge Setup
1. Open the game and click **Judge Challenge** (`90 s · fixed seed`).
2. Complete or skip (`Esc`) the pre-match **15s Interactive Drill** before the match starts so the judge sees the live 90s clock start cleanly at `1:30`.
3. Every run uses fixed seed `20261216`, same forest map, same tiger spawn `(14, 8)`, and deterministic events—zero scripted wins or hidden boosts.

### Two-Minute Live Demo Script

| Time | Action | Narration |
|---|---|---|
| `0:00` | Show Menu | *"In Chennai, an escaped tiger took 8 days to bring home safely. STRIPE compresses that operation into 90 seconds—where you cannot command nature, you can only change its choices."* |
| `0:12` | Click **Judge Challenge** & click **Skip Drill** (`Esc`) | *"First-time players get a 15-second practice sandbox before the official wall-clock timer starts. Now the real 90-second match begins."* |
| `0:20` | Press `1` (Drone), hover over center forest, click | *"The tiger is hidden in fog. Selecting Drone activates Tactical Foresight—showing confidence and acoustic uncertainty before I commit. Clicking reveals STRIPE and its live cyan path."* |
| `0:32` | Press `4` (Bait), hover 3–4 tiles left of tiger (don't click immediately) | *"Watch Tactical Foresight: before placing Bait, I see the predicted yellow corridor, +26 Trust, -10 Fear, and Low civilian risk. Now I deploy."* |
| `0:45` | Wait for tiger to eat, point out **Satiation** & **Behavioural Intel** | *"Eating builds trust, and now it's temporarily satiated—so spamming bait won't shortcut the match. Meanwhile, Monsoon hits and dynamic emergencies warn us on the map."* |
| `1:00` | Hover `2` (Floodlight) ahead of an exit if needed, then space Bait #2 and #3 toward the west Crate | *"Floodlights steer the tiger away from red City exits—but control costs trust if placed directly on it. Two well-paced baits unlock the green Crate at Trust 70+."* |
| `1:20` | Tiger enters Crate -> **Mission Debrief** | *"STRIPE walks into the enclosure voluntarily. On the debrief screen, judges see real recorded Fear/Trust graphs, best & costliest decisions, and an 8-second compressed replay."* |
| `1:45` | Press `R` for quick failure contrast (optional): drop 2 Floodlights directly on tiger | *"If a commander tries to force it with bright lights, Fear spikes past 75 into Panic Bolt—proving our core rule: control costs trust."* |

---

## Summary of Changes: STRIPE 1.0 → STRIPE 2.0

1. **Strict Wall-Clock Timer Compliance:** Anchored matches to monotonic `performance.now()` deadlines (`deadlineMs`) and `game.forceTimeout()`; isolated the tutorial into a pre-match sandbox so pause/help/tab-switching never grant extra time or allow post-deadline wins.
2. **Explainable Utility AI (`brain.ts`):** Replaced the 3-branch route selector with 7 competing intentions, spatial environmental disturbance memory, satiation, diminishing repeat-bait trust, panic hysteresis (`75` entry / `63` exit), and live Behavioural Intel explanations.
3. **Tactical Foresight Engine (`foresight.ts`):** Added real-time, read-only hover predictions (corridor, Fear/Trust Δ, civilian exposure, alternative intentions, confidence %) that strictly respect fog of war.
4. **Fair Dynamic Emergency Director (`events.ts`):** Added 7 telegraphed emergencies with 4s warnings, opening grace period, end-of-match cutoff, occasional paired emergencies, and route-reachability safeguards.
5. **Visual & Audio Redesign (`renderer.ts`, `sfx.ts`):** Upgraded to 2.5D tropical forest & terracotta village art, daylight/monsoon/night lighting, thermal drone scanlines, pose-specific tiger animations, reduced-motion support, and continuous offline Web Audio soundscapes + radio dispatches.
6. **Command UI, Practice Sandbox & Telemetry Debrief (`GameScreen.tsx`, `Tutorial.tsx`, `EndScreen.tsx`):** Added pre-match interactive drill, Tactical Foresight HUD card, Fear/Trust SVG telemetry chart, best/costly decision attribution, and optional 8-second compressed replay.
7. **Expanded Verification:** Added `tests/humanBot.ts` (human-information-only bot), Foresight isolation/uncertainty tests, determinism & emergency tests, and 150+ seeded match simulations.

---

## Known Limitations

- Automated verification ran across 150+ seeded simulations in Vitest (`tests/balance.test.ts`, `tests/engine.test.ts`, `tests/reachable.test.ts`) using both omniscient and human-information-only bots; live browser smoke verification was also performed on `vite preview` checking menu flows, pre-match practice sandbox, countdown timer, Drone/Bait deployment, Tactical Foresight previews, and 0 console errors. Full end-to-end human playtesting across complete 180s matches was not manually performed in this session.
- Audio synthesis requires a user gesture (click/keypress) in modern browsers before `AudioContext` transitions from `suspended` to `running`.
- Designed primarily for desktop/laptop viewports (`>= 900px` wide); narrow viewports (`< 900px`) hide the footer Tactical Foresight text card while keeping the on-canvas hover forecast active.
