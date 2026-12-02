# Ledger: Fully-Grown

What happened, newest first, one line per finished task. This is history, not rules; rules live in `DECISIONS.md`.

- **Format:** `- YYYY-MM-DD | persona | task | done/partial/blocked | link | note`. The note holds what git can't: why, and what's still open. It ends with `Learned:` and one sentence when the task taught something worth remembering.
- **Who writes it:** the manager, just under the `---` below, usually in the commit that merges the task. Routine scheduled runs with nothing notable get no line.
- **Reading:** the top 10 entries are the recent picture.
- **Size:** past 40 entries, the curator rolls the oldest into monthly summaries in `LEDGER-HISTORY.md`.

---

- 2026-12-01 | manager | T5: Fix stale e2e test `smoke.spec.ts:84` (sun legend `h/day`) | done | b04f80b | Nothing left to do, so dropped from the queue: b04f80b updated the test with the new UI on 2026-11-25. On main at dcc9d69, 10 of 11 e2e tests pass; only T6's fails.
- 2026-12-01 | curator | T1: Publish the render-lab review | done | reports/2026-11-19-render-lab-review.md | Kept in the private state repo until T8 and T9 fixed its security and error-handling findings (1, 2, 4, 5, 8, 10). Findings 3, 6, 7, 9 and 11-14 are still open; 3, 6 and 7 need one run with real keys.
- 2026-12-01 | engineer | T9: Render lab: skip services without keys, check HTTP errors, require sharp | done | claude/T9 | Fixes findings 4, 5, 8 and 10 of the T1 review and adds `.env.example`. A fresh review passed but found two regressions, now first in T13: sharp is checked only after the paid call, so a missing sharp still pays for images it then discards, and with no key set the review page shows nothing. Learned: check every local requirement before the first paid call, not where it's used.
- 2026-12-01 | engineer | T8: Lock the render-lab review server to this computer | done | claude/T8 | Fixes findings 1 and 2 of the T1 review: the server listens on 127.0.0.1 only, checks Host and Origin, takes only JSON up to 64 KB, and validates every plant, file name, service and score. A fresh review passed after 86 crafted requests. Its follow-ups, starting with tests for the server itself, are T13. Learned: a server that starts the moment its file is imported can't be tested, so its checks need a handler that tests can call.
- 2026-12-01 | curator | T11: Join the team: AGENTS.md and the project's own records | done | claude/T11 | LEDGER.md, BACKLOG.md and the T3 report moved here from the state repo. The 229-line decisions log is kept whole as DECISIONS-HISTORY.md; DECISIONS.md holds the 13 rules in force that CLAUDE.md doesn't already carry. Review found CLAUDE.md's 1 mm rule tolerance is stale (the code uses 1.5 in); added to T7. Learned: a decisions file that grew as a dated log mixes rules with history, so split it rather than reformat it.
- 2026-11-20 | engineer | T2: Fix the 5 TS5097 typecheck errors in scripts/render-lab | done | 9e831d3 | Import paths ended in `.ts`, which also broke `npm run build`. Squash-merged to main; the build wasn't rerun after the merge.
- 2026-11-19 | engineer | T3: Check SPEC.md's phases against the code and tests | done | reports/2026-11-19-phase-check.md | Phases 1-3 and 4c done, 4a and 4b only partly evidenced, 4d and 5 missing as stated. Two stale e2e tests and stale test counts became T5-T7 and T10.
- 2026-11-19 | engineer | T1: Review the AI render workflow in scripts/render-lab (read only) | done | held privately | Held.
