# AGENTS.md

Stephen's agent team works on this project. Before anything else, read `AGENTS.md` in Team-Stephen (https://github.com/3DStephen/Team-Stephen): look for a checkout beside this repo, or clone it there. It says how to work; this file says what's particular to this project.

## Project

A local, single-user web app for planning a home orchard: draw garden areas, buildings, paths and grape rows, place fruit trees under live spacing rules, and check sun hours, generated layouts and a 3D view. `CLAUDE.md` has the file map and the rules for changing the code; `SPEC.md` describes the app as built.

- **Visibility:** public: everything here is public, records included.
- **Records:** `DECISIONS.md`, `LEDGER.md`, and `BACKLOG.md` at the root; design notes in `designs/`; task reports in `reports/`. `DECISIONS-HISTORY.md` is the dated history behind earlier choices, kept for reference.
- **Setup:** `npm install` (Node 20.19+ or 22.12+). Before the first `npm run e2e`: `npx playwright install chromium`.
- **Checks:** `npm run typecheck`, `npm test` and `npm run build`; for UI changes also `npm run e2e`, with `npm run dev` running on port 5173. All must pass before a branch is pushed, apart from e2e tests that already fail on `main` (see Surprises).
- **Code:** `src/lib/` (geometry, rules, sun, optimizer, ground, persistence, render), `src/components/` (`Canvas.tsx` is the 2D editor, `Scene3D.tsx` the 3D view), `src/workers/`, `tests/` (Vitest), `e2e/` (Playwright), `scripts/` (climate fetch, plant library, render lab).
- **Design standards:** `DESIGN.md`; read it before any UI change. `DESIGN_old.md` is the previous version.
- **Never commit:** `*.plants` garden files and `Projects/*` (only `Projects/examples/` and `Projects/README.md` are tracked), `Assets/` and `*.fbx` house scans, `scripts/site.config.json` and `src/data/site.local.json` (home address and coordinates), `.env` files, and `scripts/render-lab/out/`. All are in `.gitignore`; never force-add them.
- **Surprises:**
  - `CLAUDE.md` predates the team. Where it says to append to `DECISIONS.md`, propose the rule in your report instead. Its "No git yet", its test counts and its 1 mm rule tolerance are out of date: the code and tests use 1.5 in (`ruleToleranceM`).
  - On 2026-11-25, two e2e tests failed on `main`: the sun legend's "h/day" text and the 3 in grid snap. Check whether they still fail there before blaming your change.
  - The `/comfy` proxy to a local ComfyUI exists only under `npm run dev`.
  - Some browser-only code has never run in a browser, and the AI picture pass has only run against a stand-in for ComfyUI; `CLAUDE.md` lists which.
