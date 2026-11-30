# Fully Grown

Local, single-user web app for planning a home orchard: draw the lot, place fruit trees, get live spacing rules, a sun heatmap and auto-generated layouts. Full spec: `SPEC.md`. Choices and deviations: `DECISIONS.md`.

## Run it

Needs Node.js 20.19+ or 22.12+ (check with `node -v`).

```
npm install
npm run dev
```

Then open the address it prints (normally http://localhost:5173). The app makes no network requests while running.

On Windows you can instead double-click **`Start Fully Grown.bat`** in the project folder: it installs packages on first run, starts the server and opens the app in your browser. Close its window to stop the server.

To try the newest pull request instead, double-click **`Test Latest PR.bat`**. It needs the [GitHub CLI](https://cli.github.com) (run `gh auth login` once). It stops without changing anything if you have uncommitted edits, switches to the most recently updated open PR, runs `npm install` only if that PR changed the packages, then starts the app. Go back with `git checkout main`; `Start Fully Grown.bat` shows which version it is running.

## Other commands

| Command | What it does |
|---|---|
| `npm test` | Unit tests (geometry, rules, units, export, sun, optimizer) |
| `npm run e2e` | Browser smoke tests. First time only: `npx playwright install chromium` |
| `npm run build` | Type-check and build a static copy into `dist/` |
| `npm run fetch-site` | Refresh `src/data/site.json` from the address in `scripts/site.config.json` (needs internet) |

## Quick tour

- **Draw:** Planting zone (Z), Structure (S), Area (P), Path (L), Trellis (T). Click for corners, click-drag for curves, Enter to finish. Click any shape to drag its points; double-click its outline to add a point. You can draw several planting zones. Placements snap to a 3 in grid (Settings).
- **Plants:** drag a card from the left onto the plan. "+ New plant…" under the list defines your own plant (saved with the project). A red rotating dashed outline means a spacing rule is broken; hold Shift while dropping to snap to the nearest valid spot. Alt-drag duplicates (trees, structures, vine rows…), arrows nudge. For a tree or shrub that's already there, tick "Ignore rules (existing foliage)": it can go anywhere, is drawn black, never moves, and other plants keep clear of it. To skip spacing rules for a whole dense planting, select its garden area and tick "Ignore spacing rules". Icons at each tree's upper right show sun status (green/amber/red), warnings, pruned and locked; hover for detail.
- **Right panel tabs:** Properties (or project Settings when nothing is selected), View (rotation, grid, labels, background image), Sun (heatmap, shadows, results), Optimizer.
- **Arrow keys:** pan the view; with something selected they nudge it.
- **Sun:** Sun tab. Heatmap of average direct-sun hours per day (annual by default), shadows at a chosen date and time, and a per-tree results table.
- **Optimizer:** Optimizer tab. Rearranges the unlocked trees and vine rows already in a planting zone, aiming to leave as much room as possible for more trees; it reports how many more 7 ft trees and how long a new vine row would still fit. Lock anything that should stay put. Each zone remembers its own priorities. "Fill gaps" turns leftover space into small curved flower beds and vegetable gardens (3–6 ft by default; bigger gaps are split into equal patches).
- **Files:** File → Save writes a `.plants` file. Work is also autosaved in the browser with two rolling backups (File → Restore backup…).
- **Warnings:** chill and frost warnings can be muted per species from a tree's properties; review them under Settings → Muted warnings.
- **Export:** File → Export JSON (Unreal or Web/three.js preset).

## Layout

```
src/data/        species.json, site.json (all plant and climate numbers)
src/lib/         geometry, rules, units, export, persistence, sun/, optimizer/
src/workers/     Web Workers for sun analysis and the optimizer
src/components/  React UI (Canvas is the 2D editor)
src/assets/icons species icons
tests/           Vitest unit tests        e2e/  Playwright smoke tests
scripts/         one-time climate fetch
```

## License

Copyright 2026 Stephen Phillips (https://github.com/3DStephen).

Fully Grown is licensed under the [PolyForm Noncommercial License 1.0.0](LICENSE). You may use, modify, and share it for noncommercial purposes. Anyone who shares a copy must keep the license and the `Required Notice:` line in `LICENSE`. For commercial use, contact the author.

Third-party software included in Fully Grown keeps its own licenses. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
