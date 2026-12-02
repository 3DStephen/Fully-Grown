# The failing e2e snap test (T6)

On 2026-12-01, `e2e/smoke.spec.ts:414` was the only e2e test failing on `main` (10 of 11 passed at dcc9d69). It checks that a tree dropped from the plant tray lands on the placement grid.

## Cause: the test was stale, not the app

The test checked a 3 in grid (`step = 0.3048 / 4`). The app has used a 2 in grid since the first commit:

- `DEFAULTS.snapStepM` is `ft(1 / 6)`, 2 in (`src/lib/config.ts:16`).
- SPEC.md says 2 in (§4 "Snapping", §12 step 4), and `tests/capacity.test.ts:47` checks placements on the 2 in grid.
- Saved projects that stored the old 3 in default are moved to 2 in when they load (`src/lib/persistence.ts:50-51`, whose comment says so).

The drop at (15.13 ft, 12.41 ft) lands on a multiple of 2 in that isn't a multiple of 3 in, so the check failed. The app behaves as documented.

## Fix (branch `claude/T6`)

- The test checks the 2 in step, and its title and comment say 2 in.
- Three other places still said 3 in and now say 2 in: the Snap step tooltip in Settings (`src/components/SettingsPanel.tsx:46`), and the comments in `src/components/Canvas.tsx:158` and `src/types.ts:140`.
- `DECISIONS-HISTORY.md` keeps its heading "3 in placement grid"; it's the dated record, and its text already says the default is 2 in.

## Checks

Typecheck, 172 unit tests and the build pass. e2e: 11 of 11 pass at 2963ec8.
