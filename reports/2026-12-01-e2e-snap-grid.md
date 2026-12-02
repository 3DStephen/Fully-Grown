# The failing e2e snap test (T6)

On 2026-12-01, `e2e/smoke.spec.ts:414` was the only e2e test failing on `main` (10 of 11 passed at dcc9d69). It checks that a tree dropped from the plant tray lands on the placement grid.

## Cause: the test was stale, not the app

The test checked a 3 in grid (`step = 0.3048 / 4`). The app has used a 2 in grid since the first commit:

- `DEFAULTS.snapStepM` is `ft(1 / 6)`, 2 in (`src/lib/config.ts:16`).
- SPEC.md says 2 in (§4 "Snapping", §12 step 4, §18), and `tests/capacity.test.ts:47` checks placements on the 2 in grid.
- Saved projects that stored the old 3 in default are moved to 2 in when they load (`src/lib/persistence.ts:50-51`, whose comment says so).

The drop at (15.13 ft, 12.41 ft) lands at (182 in, 148 in): on the 2 in grid but not the 3 in grid, so the check failed.

**Stephen should confirm 2 in.** The only dated decision, of 2026-11-12 (`DECISIONS-HISTORY.md:54`), is headed "3 in placement grid". Its text says the default is 2 in and that saves holding the old 3 in default are migrated, but nothing records when or why the default moved. If 3 in is what you want, change `DEFAULTS.snapStepM` and the migration instead, and undo the text changes below.

## Fix (branch `claude/T6`)

- The test checks the 2 in step, and its title and comment say 2 in.
- Five other places still said 3 in and now say 2 in: `README.md:31`, SPEC §15's Phase 3 line (`SPEC.md:437`), the Snap step tooltip in Settings (`src/components/SettingsPanel.tsx:46`), and the comments in `src/components/Canvas.tsx:158` and `src/types.ts:140`.
- Follow-up: the test checks only that the tree is on the 2 in grid, which a 4 in or 6 in step would also pass. Checking the exact landing spot would catch those, if it proves stable across machines.
- `DECISIONS-HISTORY.md` keeps its heading "3 in placement grid"; it's the dated record, and its text already says the default is 2 in.

## Checks

Typecheck, 172 unit tests and the build pass. e2e: 11 of 11 pass at 2963ec8. A fresh review passed and found the README and SPEC §15 mentions, now fixed.
