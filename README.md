# Last Ember

A small low-poly 3D wilderness survival game built with TypeScript, Three.js and Vite.
Scavenge wood and berries by day, hold the campfire against the infected by night,
and survive three nights (then optionally continue in endless mode).

## Run

```bash
npm install
npm run dev
```

Open http://127.0.0.1:5188.

## Build and test

```bash
npm run build   # type-check + production build
npm test        # Playwright visual and scripted-input playtests
npm run preview # serve the production build at http://127.0.0.1:4188
```

Append `?debug` in development to open the tuning panel. Test hooks
(`window.__THREE_GAME_DIAGNOSTICS__`, `window.__THREE_GAME_TEST_HOOKS__`) are
exposed only in development builds.

## Controls

| Keyboard / mouse | Touch | Action |
|---|---|---|
| `W A S D` / Arrows | Stick | Move |
| Mouse | Movement direction | Aim |
| `Click` / `J` | HIT | Swing bat |
| `Shift` | RUN | Sprint (exhausts at 0 stamina until 25) |
| `Space` | DASH | Dodge |
| `Q` | EAT | Eat berries |
| Walk to fire | Walk to fire | Feed wood |
| `P` / `Esc` | II | Pause |
| `R` (twice) | ↻ (twice) | Confirm restart |

## Survival rules

- Day: gather wood (carry limit 8) and berries; resources respawn slowly in new
  spots away from you.
- Night: infected converge on you. The lit campfire is solid, burns nearby
  infected, and keeps the night cold away. Feed it wood before it goes out.
- Hunger drains continuously; at zero you take starvation damage. Eat berries.
- Dawn sunlight burns remaining infected without awarding kills or score.
- Survive 3 nights to win, then continue into endless mode with scaling infected.
- Audio settings (mute, volume) and best score are saved in local storage.
- Reduced-motion preferences are respected.

Licence: to be chosen by the project owner.
