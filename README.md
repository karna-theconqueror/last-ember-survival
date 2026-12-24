# Last Ember

A 3D wilderness survival game built with TypeScript, Three.js and Vite, featuring
CC0 Quaternius fully clothed, hooded GLB characters and 86 shared animations, a third-person
orbit camera, dense pine forest with cabin/watchtower, and warm firelight with
smoke, embers and bloom. Scavenge wood and berries by day, hold the campfire
against the infected by night, and survive three nights (then optionally continue
in endless mode). See [CREDITS.md](CREDITS.md) for asset sources and licences.

## Run

```bash
npm install
npm run dev
```

Open http://127.0.0.1:5188.

## Deploy

Run `npm run deploy:pages` to build with `GITHUB_PAGES=true` (base
`/last-ember-survival/`) and push `dist/` to the `gh-pages` branch, served at
https://karna-theconqueror.github.io/last-ember-survival/.
Set **Settings → Pages → Build and deployment → Deploy from a branch →
gh-pages / (root)** once if it is not already configured.

## Build and test

```bash
npm run build   # type-check + production build
npm test        # Playwright visual, flow and scripted-input playtests
npm run preview # serve the production build at http://127.0.0.1:4188
```

Append `?debug` in development to open the tuning panel. Test hooks
(`window.__THREE_GAME_DIAGNOSTICS__`, `window.__THREE_GAME_TEST_HOOKS__`) are
exposed only in development builds.

## Screen flow

Loading → Intro (20 s, skippable, only on the first visit) → Main Menu →
Character Select → Game → Level Up → Night Summary → Victory or Game Over,
with Pause, Settings and confirmation overlays above the game.

## Characters and unlocking

| Character | Special | Unlock |
|---|---|---|
| Scout | Dodge cooldown 15% shorter | Unlocked |
| Lumberjack | Axe (+35% damage), slower, +1 wood per log | Survive 1 night |
| Medic | Lower health, stronger berries, heals near fire | Survive 3 nights |
| Hunter | Fast, low health, bow with draw/aim/release and limited arrows | Reach level 6 |

**Why level 6 for Hunter?** A normal 3-night run yields roughly 520–670 XP
(~21 kills ≈ 250 XP, boss 150 XP, ~60 resources = 120 XP, 3 nights = 150 XP).
Level 8 requires 875 XP, which is unrealistic in one 3-night run; level 6
requires 500 XP and is achievable, while unlocks persist across runs.

## Leveling and perks

XP: shambler 10, runner 15, brute 30, boss 150, resource 2, night survived 50.
XP to advance from level L: `50 + 25 × (L - 1)`. Each level offers 3 random
perks (damage, attack speed, max health, max stamina, move speed, pickup radius,
slower fire burn, more healing), stackable up to 3 times. Levels and perks reset
each run; unlocks, best score and settings persist in local storage.

## Controls

| Keyboard / mouse | Touch | Action |
|---|---|---|
| `W A S D` / Arrows | Stick | Move |
| Mouse | Movement direction | Aim |
| `Click` / `J` | HIT | Attack (hold to draw bow as Hunter) |
| `Shift` | RUN | Sprint (exhausts at 0 stamina until 25) |
| `Space` | DASH | Dodge |
| `Q` | EAT | Eat berries |
| Walk to fire | Walk to fire | Feed wood (carry limit 8) |
| `C` / `◎` | ◎ | Cycle camera angle (Standard, Close, Tactical, Wide) |
| `P` / `Esc` | II | Pause |
| `R` (twice) | ↻ (twice) | Confirm restart |

## Survival rules

- Day: gather wood and berries; resources respawn slowly in new spots away from you.
- Night: infected converge on you; a lit campfire is solid, burns nearby infected,
  and keeps the night cold away. Night 3 brings a boss with a telegraphed ground slam.
- Hunger drains continuously; at zero you take starvation damage. Eat berries.
- Dawn sunlight burns remaining infected without awarding kills or score.
- Pausing and menus freeze hunger, fire, enemies and timers.
- Reduced-motion preferences, screen shake, graphics quality, camera angle,
  music/effects volume and mute are configurable in Settings.

Licence: to be chosen by the project owner.
