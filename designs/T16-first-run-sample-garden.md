# T16: First-run sample garden

Status: design for Stephen's approval. Nothing is built. The build is T17.
Written 2026-12-02 by the designer. Reads DESIGN.md §8 and §14.5, SPEC §17, `src/hooks.ts` (`useAutosave`), `src/components/GettingStarted.tsx`.

## The problem

A first-time user opens an empty plan with a tool rail and no idea what a finished garden looks like. DESIGN.md §14.5 already says the app should open a skippable sample garden with "Start my garden" always visible; this note settles how it loads, what it looks like, how it's dismissed, and what it must not do to the user's saved work.

## What exists today

- `Projects/examples/example.plants`: 4 garden areas, 3 buildings, 1 path, 1 grape row, 11 trees, 1 custom plant. Placeholder location (San Diego city center). No personal data, schema v5, so no migration.
- On start the store holds `newProject()` (empty). If an autosave with content exists, a "Restore it" prompt shows (`App.tsx`, `useAutosave`).
- The "N of 5 basics" chip (`BasicsChip`) counts what is in the project, and sets a localStorage flag the first time all five are done.

## Alternatives

### A. Open the sample automatically on first run (the existing plan)

```
┌ Hillside garden ▾        [2D|3D]                Export ┐
│ ┌──────────────────────────────────────────────────┐ │
│ │ Sample garden: look around, move things.  [Start my garden] │
│ └──────────────────────────────────────────────────┘ │
│  rail     (plan with 11 trees, buildings, a path)     │
```
- Pros: the app is alive in the first second; the user sees sun, Arrange and 3D working on real content before drawing anything. Matches DESIGN §14.5 (approved 2026-11-25).
- Cons: someone who knows what they want sees a garden they must dismiss; risk of the sample leaking into autosave or backups unless guarded.

### B. Empty plan with a welcome card

```
│            ┌────────────────────────────┐             │
│            │ Plan your orchard           │             │
│            │ [Start my garden]           │             │
│            │ [Look at a sample first]    │             │
│            └────────────────────────────┘             │
```
- Pros: no surprise content; nothing to clean up. The sample is one deliberate click away.
- Cons: one more click before the app shows what it does; the empty plan is still behind the card. Departs from §14.5.

### C. A, but only the banner, with the sample reachable later

Same as A, plus a Project menu item "Open the sample garden" so the user can come back to it at any time, also used by A's recommendation below.

## Recommendation

**A, with C's menu item.** It is the design Stephen already approved in DESIGN.md §14.5, it teaches fastest, and the risks of A are all guardable with the rules below. B is the fallback if Q1 says the auto-open feels pushy.

## Exact behavior to build (A + C)

**When it opens.** Once, in a browser, at start-up, only if all of these hold: no autosave slot with objects (the restore prompt takes priority, `useAutosave` already finds this), `localStorage['fully-grown:sample-seen']` isn't `1`, and the store is still at revision 0. Then load the sample and set `sampleSeen = 1` (so closing and reopening never shows it again unasked). If storage is blocked, don't open it (never loop).

**How it loads.** Fetched from the app's own files, so D-1 (no network) holds. Import `Projects/examples/example.plants` with Vite's `?url` so there is one copy, then run it through `unpackProject` and `loadProject`, the same path "Open" uses (so `migrate()` applies). File name shown as "Sample garden". No schema change.

**The banner.** A `Surface` pill, top-center, where the hint pill lives (hidden while a tool's hint pill is showing is not needed: it only shows while nothing is being drawn). Text: "Sample garden. Look around and move things." Button: **Start my garden** (primary, accent). 375 px wide: text wraps to two lines, button on its own row, 44 px tall. Banner is not dismissable on its own; the only exit is "Start my garden".

**While the sample is showing (`sampleActive` in the store).**
- Everything works as normal (select, move, Sun, Arrange, 3D, undo).
- Autosave is switched off, so the sample and any play with it never reach the working slot or the backups, and never trigger "An autosaved design was found" next time.
- The basics chip is hidden and its `basics-done` flag is not set (the sample would otherwise count as 4 or 5 of 5 and fire the celebration).
- Save and Export still work. Saving a `.plants` file from the sample turns `sampleActive` off (the user chose to keep it) and autosave resumes.

**"Start my garden".**
- If nothing was changed (revision is still the sample's), start at once. If the user changed something, confirm first: "Start a new garden? The sample and your changes to it won't be kept." with **Start my garden** / **Keep exploring**.
- It calls `newProject()`, clears `sampleActive`, resets undo, shows the basics chip at "0 of 5 basics", and opens the pinned "Your garden" list so the first step ("Show your yard") is on screen.
- Success feedback: the banner springs out (150-250 ms, reduced motion: instant). No celebration; those are rare (§9).

**Coming back.** Project menu, above "New garden": **Sample garden** opens it again (same banner and rules). If the current project has unsaved changes, it uses the same confirm as New garden. It does not touch `sample-seen`.

**Empty/error states.** If the sample file fails to load, show no banner, leave the empty plan, and log nothing to the user (they lose nothing). The Project menu item shows a toast "Couldn't open the sample garden" if it fails there.

**Tests for the build.** Unit: first-run rule (no flag + no autosave + revision 0 → opens; flag set, or autosave present, or storage throws → doesn't). e2e: fresh context shows the banner and 11 trees; after "Start my garden" the plan is empty and chip reads "0 of 5 basics"; reload shows neither the sample nor the banner; with autosave present the restore prompt shows instead. Screenshot at 1440, 768, 375, light and dark (DESIGN §12, §13). Update DESIGN.md §8 and §14.5, and SPEC §8.1/§17.

**Not in this design:** the 3-5 contextual tips of §8 (separate pass), and replacing the sample's content.

## Questions for Stephen (also in `questions.md`)

1. Q9: Should the sample open by itself on first run (A), wait behind a welcome card (B), or open by itself with a Project menu item to return to it (A + C, recommended)?
2. Q10: Edits made to the sample: leave them unsaved (no autosave, recommended), or autosave like any garden?
3. Q11: Is the current sample (San Diego placeholder, 11 trees, 4 areas, 3 buildings, a path, a grape row) the garden you want new users to see, or should I design one with a slope for the Ground shape and 3D?
