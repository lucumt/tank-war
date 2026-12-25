# Tank Battle · Armored Assault

English | [简体中文](./README.zh-CN.md)

A top-down tank battle game built with pure HTML + CSS + vanilla JavaScript. No build step, no network access, and no third-party dependencies — just double-click `index.html` to run it offline in a browser.

Project URL: <https://github.com/lucumt/tank-war> (the GitHub icon in the top-right corner opens it directly)  
For implementation details and system architecture, see [ARCHITECTURE.md](./ARCHITECTURE.md).

## Quick Start

You can open `index.html` directly in a browser to run the game — double-click it, or drag it into the browser window (Edge / Chrome desktop browsers recommended). No installation, build step or network connection is required, so it runs straight from the local file.

To serve it from a local server instead, run the following in the current directory:

```bash
python -m http.server 8000
# then visit http://localhost:8000
```

Once on the page, press `Enter` or click "Start Battle". Due to browser autoplay policies, sound effects start after the first click / keypress.

## Controls

| Key | Action |
| --- | --- |
| `W` `A` `S` `D` | Move the hull (does not change gun direction) |
| `←` / `↑` | Rotate the turret counter-clockwise by one step angle |
| `→` / `↓` | Rotate the turret clockwise by one step angle |
| `Q` / `E` | Hold to fine-tune the gun continuously (counter-clockwise / clockwise) to any angle |
| `Enter` | Fire a shell (hold to fire continuously once reloaded) |
| `P` / `Esc` | Pause / resume |
| Home `←` `→` or `1` `2` `3` | Switch difficulty |
| Top-right "Clear Records" | One-click wipe of local history data (difficulty, enemy count, turret step, mute setting) |
| Top-right GitHub icon | Open the project repository in a new tab <https://github.com/lucumt/tank-war> |

### Gun Aiming

- **Step rotation**: each press of an arrow key rotates the turret by exactly one configured angle; holding the key does not rotate continuously. You can pick `10° / 15° / 20° / 30° / 45°` at any time in the "Turret Step" dropdown of the "Controls" panel on the right; the default is `30°`. For example, at `20°` you can hit 18 directions (including diagonals that are not multiples of 45°, such as 20°, 40°), and at `10°` you can hit 36 directions.
- **Any angle**: hold `Q` (counter-clockwise) or `E` (clockwise) to continuously fine-tune the gun; together with the precise angle readout on the HUD (e.g. `067°`) you can aim and fire in any direction; pressing an arrow key at any time continues stepping by one configured angle from the current angle.
- The right HUD shows gun bearing and angle in real time, and a dashed aim line and impact reticle are drawn in front of the turret.

## Three Difficulties and Manual Enemy Count

The home screen offers "Easy / Normal / Hard". Each difficulty differs in **enemy count, obstacle count, enemy stats, crew (lives) count, level pacing and score multiplier**, and the selection is stored locally in the browser.

| Difficulty | Crew | Auto enemy count (levels 1 / 2 / 3) | Obstacle count (levels 1 / 2 / 3) | Enemy traits | Score multiplier |
| --- | --- | --- | --- | --- | --- |
| Easy | 5 | 4 / 6 / 7 | 42 / 34 / 46 | Thin armor, slow fire rate, low accuracy | ×0.8 |
| Normal | 3 | 6 / 8 / 10 | 60 / 56 / 76 | Standard stats | ×1.0 |
| Hard | 2 | 8 / 11 / 13 | 90 / 86 / 108 | Thick armor, fast fire rate, high accuracy, more on screen | ×1.5 |

Each level's obstacle layout changes with difficulty as well, not just the counts.

**Enemy count (per level)** can be set manually below "Select Difficulty" on the home screen:

- The default is "Auto" mode, which uses the presets in the table above for the selected difficulty and level. The input box shows the default count for level 1 of the current difficulty (with a grey-white background), and the hint text lists the counts for all three levels.
- Click `−` / `+` or type an integer `1–30` directly into the input to switch to manual mode: every level spawns that many enemies; out-of-range values are clamped to `1` or `30`; clearing the input and confirming returns to Auto mode.
- Manual counts fill or truncate using the difficulty's enemy-type ratio cycle; the difficulty's enemy stats, obstacle layout, crew count and score multiplier still apply.
- Pressing `Enter` first commits the number in the input box, then starts the battle immediately; the manual count is saved locally and shared across all three levels.

## Gameplay and Content

- **Three-level campaign**: Outpost Line → River Valley Pass → Steel Fortress; each level has three map and enemy composition variants (Easy / Normal / Hard).
- **Three enemy types**: light scout tank (fast), medium tank (balanced attack and defense), heavy tank (thick armor, heavy firepower).
- **Destructible and indestructible terrain**: brick walls collapse after two hits, steel plates only spark, water blocks hulls but shells fly over it, bushes slow tanks and block line of sight.
- **Tank rendering**: everything is drawn in real time on Canvas, including tracks, fenders, toolboxes, engine deck, turret hatch, muzzle brake, camouflage, battle scorch marks, antennas and identification markings, plus track ruts and explosion wrecks.
- **Tank solid collision**: player vs enemy and enemy vs enemy hulls all collide; no two tanks ever overlap; when blocked, enemies change lanes, queue, side-step or briefly back off — they never clip through each other.
- **Enemy AI**: based on 20px half-tile clearance navigation (tanks of different sizes take different lanes); aims, maneuvers and fires with line of sight, and approaches along a path without it; pathfinding predicts other tanks' occupancy and actively avoids them.
- **Combat feedback**: metal impact sounds on armor hits, ricochet hints, brick wall shattering, steel plate ringing, muzzle flash, explosion shockwaves and screen shake.
- **All sound effects and music synthesized in real time**: main gun, enemy cannon, armor hits, steel plates, brick walls, explosions, reload, empty chamber, diesel engine and track sounds while driving, a continuous tactical background music loop during battle, and victory/defeat jingles are all generated by the Web Audio API — there are no audio asset files.

## Local Data and One-Click Clear

The game stores only a few preferences in browser `localStorage`; it does not collect or upload any information:

| Key | Content |
| --- | --- |
| `tk-diff` | Selected difficulty (`easy` / `normal` / `hard`) |
| `tk-enemy-count` | Manually set enemy count per level (`1–30`; not saved in Auto mode) |
| `tk-turn-step` | Angle rotated per arrow-key press (`10` / `15` / `20` / `30` / `45`) |
| `tk-muted` | Mute state (`1` / `0`) |

Click "Clear Records" in the top-right corner of the page to wipe all local history keys starting with `tk-` in one click: difficulty returns to "Normal", enemy count returns to "Auto", turret step returns to `30°`, sound returns to on, and a toast is shown. It takes effect immediately on the home and result screens; clicking during a battle does not interrupt the current level — turret step and sound reset to defaults immediately, and difficulty and enemy count return to defaults when you go back to the home screen or open the page next time.

## Architecture Overview

The game is a zero-build, zero-dependency static single-page application. All runtime logic lives in `game.js` wrapped in a single IIFE closure, so it can run directly from `file://`:

- **Entry and UI**: `index.html` provides the semantic skeleton, HUD, overlay mount point and controls; `styles.css` implements the wartime command-console theme and responsive layout; `game.js` is organized into 18 numbered sections.
- **Main loop and state machine**: `requestAnimationFrame` drives `frame()`, which dispatches `update(dt)` for the full simulation while playing, `updateAmbient(dt)` on result screens (so particles and screen shake fade out naturally), and renders only in menu / paused. States: `menu → playing ⇄ paused → stageclear / victory / gameover`.
- **Rules and entity layer**: player / enemy updates, spawn queue, tank separation, sub-stepped shells (≤ 6px per step), tile damage, scoring and level progression.
- **Collision and navigation**: circle-vs-rectangle tile checks, tank-vs-tank bounding-circle solid collision (center distance always ≥ r₁ + r₂ + 0.5px), and 20px half-tile BFS distance fields computed per tank clearance class (`scout 23px`, `medium 27.5px`, `heavy 29.8px`), letting enemies pass through two-tile corridors and change lanes ahead of other tanks.
- **Rendering pipeline**: tanks, water, particles and effects are drawn live on Canvas 2D in 960×600 logical coordinates; ground, brick, steel and bush sprites are procedurally pre-rendered offscreen at startup for detail and performance.
- **Audio and music system**: every sound effect is synthesized at runtime with the Web Audio API (layered transients, distorted noise bursts, inharmonic metallic modes, oscillators and envelopes); the diesel engine and track layers follow the tank's movement, and a 16-bar synthesized tactical music loop (104 BPM, D minor, pad / bass / drums / lead) plays continuously during battle with pause/result ducking. All audio passes through dynamics compression; there are no audio files.
- **Configuration and persistence**: `LEVELS`, `ENEMY_SPECS`, `DIFFICULTIES` and `ART` centralize level maps, stats and art parameters; preferences are validated and stored under `tk-*` keys in `localStorage`.
- **Testability**: `window.__tankDebug` exposes state snapshots, teleport / spawn helpers, fixed-step simulation and tank-overlap auditing for automated verification.

For the full architecture design — module boundaries, data model, physics and pathfinding, rendering pipeline, audio recipes, UI design and debug interface — see [ARCHITECTURE.md](./ARCHITECTURE.md).

## File Structure

```
tank-war/
├── index.html              Page structure, HUD, controls panel, home & result overlays
├── styles.css              Wartime command-console visual style and responsive layout
├── game.js                 Game logic, Canvas rendering, AI, sound synthesis
├── favicon.ico             Site icon (embedded 16 / 32 / 48 px PNGs)
├── README.md               Player guide (English, shown by default)
├── README.zh-CN.md         Player guide (Chinese)
├── ARCHITECTURE.md         Architecture and implementation guide (English)
└── ARCHITECTURE.zh-CN.md   Architecture and implementation guide (Chinese)
```

## Technical Notes

- Uses Canvas 2D with logical coordinates of 960×600 and adapts sharpness to the device pixel ratio.
- Ground, brick, steel and bush textures are procedurally pre-rendered at startup for detail and performance.
- The sound engine includes a dynamics compressor to prevent clipping when multiple sounds play at once.
- On narrow screens the home and result overlays switch to full-screen modals; a desktop browser is recommended for full keyboard control.
