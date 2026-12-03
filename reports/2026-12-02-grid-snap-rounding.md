# T18: grid snap and the 1.5 in rule tolerance

Outcome: one cause found and fixed (the placement ghost); the other snap paths reviewed and found safe. A Playwright test drives the real ghost (headless Chromium) and fails without the fix.

## Cause

Rules pass when a distance is short by up to 1.5 in (`ruleToleranceM`). The grid is 2 in, so snapping moves a point by up to 1.41 in. When you drag a new tree from the plant list, the ghost followed the raw cursor (`Canvas.tsx`, `setCursor(w)`) and its red/ok state was judged there, but the drop landed on `snapGrid(w)`. A ghost that passed only on the tolerance could therefore become a red tree after the drop.

Unit test `tests/snap.test.ts` shows the situation exists; the e2e test `the new-tree ghost sits on the 2 in grid` is the one that fails before the fix and passes after. The unit test, `tests/snap.test.ts`, ("a spot that passes only on the tolerance can fail after snapping"): the test finds a spot beside a building that passes at the cursor and fails once snapped. 

## Fix

- `src/lib/snap.ts`: `snapToGrid(point, step, on)`, the one grid-rounding function.
- `Canvas.tsx`: `snapGrid` uses it, and the ghost's cursor is now snapped in both places that set it (the plan's pointer-move and the window-level move listener used while dragging from the tray; the first fix missed the second, which a review caught), so what you see is where the tree lands and the verdict shown is the real one.

## Every rounding spot reviewed

| Spot | Verdict |
|---|---|
| `Canvas.tsx` ghost cursor vs drop | Mismatch: fixed |
| `Canvas.tsx` tree drag (`snapGrid(add(o.pos, delta))`) | Snapped at every move, so the shown state is the real one |
| `Canvas.tsx` Shift-on-release | Tries the 9 grid points around a valid spot and keeps one only if `plantPenalty` is 0, else the unsnapped valid spot: safe |
| `Canvas.tsx` pen tools, point drag (`snapPoint`) | Move shapes, not trees; the rules see the snapped result |
| `Scene3D.tsx` tree drag (`snapTo`) | Snapped on every move: safe. It has its own copy of the rounding (follow-up) |
| `Scene3D.tsx` point drag | Snaps to the grid, same as 2D |
| `optimizer.ts` `snapState` | Keeps a snapped spot only if the total shortfall doesn't rise (`<= before + 1e-9`): never creates an error |
| `optimizer.ts` `hard()` | Uses a 1e-6 m tolerance, not the 1.5 in the rules use. Stricter, so an Arrange result is never worse than the rules say; but "feasible" there is stricter than "no red" on the plan (follow-up) |
| `rules.ts` `EPS` | 1.5 in, applied the same way in `checkPlant`, `plantPenalty`, trellis checks |
| `rules.ts` `zoneArea` | One zone uses its raw polygon (no union rounding); several zones go through clipper, which snaps to 1 mm (0.04 in), far below the tolerance |
| `findValidSpot` | Returns spots that pass on the tolerance, which is what makes the snap push possible; callers re-check after snapping |

## Not verified

- The e2e test checks the ghost's position is on the grid, not its red colour. The colour comes from the same position, so it follows.
- Touch input was not tried; it uses the same listeners.
- I did not see Stephen's project file, so his own snap errors may have another cause. If errors remain, ask him for a project file without location data.

## Follow-ups

- Make `Scene3D.tsx` use `snapToGrid` instead of its own `snapTo`.
- Decide whether the optimizer's 1e-6 tolerance should match the rules' 1.5 in (it could then place trees closer).
- CLAUDE.md says 172 tests in 23 files; it's 185 in 25 now (covered by T21).

## Ledger line

- 2026-12-02 | engineer | T18: Grid snap rounding errors | done | claude/T18 | The new-tree ghost was judged at the raw cursor but dropped on the 2 in grid, so a ghost passing only on the 1.5 in tolerance could turn red. Ghost now sits on the snapped spot; other snap paths reviewed (reports/2026-12-02-grid-snap-rounding.md). Not verified: in a browser. Learned: a tolerance and a snap step add up, so anything judged before snapping must be judged again after it.
