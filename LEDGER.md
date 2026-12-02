# Ledger: Fully-Grown

What happened, newest first, one line per finished task. This is history, not rules; rules live in `DECISIONS.md`.

- **Format:** `- YYYY-MM-DD | persona | task | done/partial/blocked | link | note`. The note holds what git can't: why, and what's still open. It ends with `Learned:` and one sentence when the task taught something worth remembering.
- **Who writes it:** the manager, just under the `---` below, usually in the commit that merges the task. Routine scheduled runs with nothing notable get no line.
- **Reading:** the top 10 entries are the recent picture.
- **Size:** past 40 entries, the curator rolls the oldest into monthly summaries in `LEDGER-HISTORY.md`.

---

- 2026-11-20 | engineer | T2: Fix the 5 TS5097 typecheck errors in scripts/render-lab | done | 9e831d3 | Import paths ended in `.ts`, which also broke `npm run build`. Squash-merged to main; the build wasn't rerun after the merge.
- 2026-11-19 | engineer | T3: Check SPEC.md's phases against the code and tests | done | reports/2026-11-19-phase-check.md | Phases 1-3 and 4c done, 4a and 4b only partly evidenced, 4d and 5 missing as stated. Two stale e2e tests and stale test counts became T5-T7 and T10.
- 2026-11-19 | engineer | T1: Review the AI render workflow in scripts/render-lab (read only) | done | held privately until T8 is merged | The findings stay private until their fixes are merged; they became T8 and T9.
