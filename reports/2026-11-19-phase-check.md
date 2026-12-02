# Phase check (T3)

`SPEC.md` phases against the code and tests in Fully-Grown `main`. Read only; I ran `npm test`, `npm run typecheck`, `npm run build` (all pass) and `npm run e2e` (9 of 11 pass). Test counts: 165 unit tests across 21 files (CLAUDE.md still says 86 unit tests; the doc is stale).

| Phase | SPEC says | My verdict | Evidence |
|---|---|---|---|
| 1 2D Core | Built | **Done** | Rules, trellis, units, geometry, persistence, export all in `src/lib/` with tests: `rules.test.ts` (291 lines, includes the v1-to-zone migration), `geometry`, `units`, `export`, `custom` tests. e2e tests 1-6 and 9-11 cover drawing, placing, moving, snapping, undo, save and restore. Caveat: e2e test 6 (3 in snapping) fails today, see below. |
| 2 Sun analysis | Built | **Done** | `src/lib/sun/` (primitives, shadows, analysis, canopy, path). `sun.test.ts` (180 lines) checks canopy, trunk and structure blocking, `canopy.test.ts` and `sunpath.test.ts` cover canopy samples and the sun chart. e2e test 1 (heatmap, scrubber, shadows) fails at the legend text, see below. |
| 3 Optimizer | Built | **Done** | `src/lib/optimizer/`, `capacity.ts`, `fill.ts`; `optimizer.test.ts` (185 lines), `capacity.test.ts`, `fill.test.ts`. e2e tests 1, 3, 4 touch the optimizer panel and gap fill. |
| 4a 3D viewer | Built | **Partial evidence** | `Scene3D.tsx`, `scene3d.ts`; `scene3d.test.ts` (95 lines) tests the pure helpers only. e2e tests 8 and 11 drive the 3D view and select-then-move and pass. No automated check of the look (flat shading, labels, shadows); that needs a screenshot by a person. |
| 4b Site model import | Built | **Partial evidence** | `model.ts`, `ModelPanel.tsx`; `model.test.ts` (49 lines) exists. The 258 MB test scan is local-only, so the "~2 s, ~370 MB" figures in SPEC cannot be reproduced here. Treat the import claim as unverified in this environment. |
| 4c Terrain model, one ground, terrain shadows | Built | **Done** | `terrain.ts`, `ground.ts`; `terrain.test.ts` (76) and `ground.test.ts` (153) test welded points, slope, extrude, base heights, path profile, plus e2e test 10 (draw a face, extrude 23 degrees, ground setting). Horizon-based hill shadows are in `sun/analysis.ts`; I found no test that names the horizon table directly (`sun.test.ts` and `ground.test.ts` may cover it indirectly, not confirmed). |
| 4d Stairs, microsite scoring, override zones, optimizer on terrain | Deferred | **Missing, as stated** | `excludeFromShadows` appears only in `src/types.ts` (a field, unused elsewhere). No `flatten` override-zone code was found (the word matches unrelated code). `optimizer.ts` has zero ground references. Stairs paths extrude in 3D (`scene3d.ts`) but there is no tally or steepness warning. SPEC §13.4 correctly says the 2D shadow outlines and optimizer are not on the ground and JSON export ignores ground heights; `export.ts` has no ground handling, confirming that. |
| 5 Polish | Deferred | **Missing, as stated, with small pieces started** | No warnings panel (warnings exist as `StatusStack` items and `warnings.ts`, per-species muting works). Harvest windows exist as data (`species.json`) and in picture-season code (`render/season.ts`), but no month scrubber or view-mode recolor in the UI (`viewMode` in the store is the 2D/3D mode, not a recolor). Export presets exist as a choice in `TopBar.tsx`; no separate presets UI. |
| Beyond the list | Not in the phase table | **Present, lightly verified** | §13.1.1 plant models and Picture studio (`SplatPlants.tsx`, `PictureStudio.tsx`, `src/lib/render/`). Tests are pure-logic only (`render-*.test.ts`, 5 files). CLAUDE.md itself says `SplatPlants.tsx`, `PictureTaker.tsx` and the spark and guides modules have never run in a browser, and the AI pass has only run against a stand-in. Treat as **partial** until opened by a person. |

## Problems found on the way

1. **Two e2e tests fail on `main`.** Both look like tests that fell behind the app, not app bugs, but I did not change the app or tests (read only).
   - `smoke.spec.ts:84` expects the sun legend text to contain `h/day`; the legend now reads "Direct sun, hours per day" followed by tick numbers. The spec text (§13.4) says the legend shows hours of direct sun per colour, so the wording changed and the test did not.
   - `smoke.spec.ts:411` expects a dropped tree to land on the 3 in grid (`onGrid`); it does not. Possible causes: snap behavior changed with v2.7 point snapping, or the test's drop position. Not diagnosed.
   - SPEC §15 says "all currently met; covered by `npm test` and `npm run e2e`", which is not true while these fail.
2. **Doc counts are stale:** CLAUDE.md says 86 unit tests and 11 e2e tests; there are 165 unit tests (e2e is 11, correct).
3. **`SPEC.md` phase table has no row for the render and picture work** in §13.1.1 even though it is built (partly). A row would keep the table honest.
4. **Spec section 15 has acceptance criteria for Phases 1-3 only.** 4a to 4c, which are called Built, have none, so "Built" for them rests on the sections' prose and a few tests.
5. `npm install` rewrites `package-lock.json` (49 lines differ) on a fresh install; this suggests the lock file was edited by hand or on another npm version. Worth a look before the next dependency change.

## Suggested follow-up tasks (for you to approve)

- Fix the two stale e2e tests (small; first diagnose the grid one).
- Update CLAUDE.md test counts and add the picture work to the SPEC phase table.
- Add 3-4 acceptance lines for Phases 4a-4c to SPEC §15.
