# Decisions: Fully-Grown

The rules in force for this project, and why. Every agent reads all of this at the start of a task and follows it, even when it would choose differently.

- **Only the manager or curator edits this file.** Everyone else proposes changes in their report.
- **Current state, not history.** When a decision replaces another, the old one is deleted in the same change. Git keeps the past.
- **At most 25 entries.** A rule that a test, linter, skill, or the project's `AGENTS.md` now carries moves there and leaves this file.

Format: a `### D-<n> · <the rule, in one line>` heading, then `Why:` and `Since:` lines, plus `Replaces:` when it replaced something. IDs are never reused.

Most rules for changing the code are in `CLAUDE.md` ("Rules for changes") and aren't repeated here. `DECISIONS-HISTORY.md` holds the dated history these were drawn from, and `SPEC.md` describes the app as built.

---

### D-1 · Nothing is fetched from the internet while the app runs
Runtime fetches stay on the same origin: the plant library in `public/splats/`, and the dev server's `/comfy` proxy to a local ComfyUI.
Why: the README promises no network requests while running, so fonts are bundled and 3D labels are canvas sprites (drei `Text` downloads a font).
Since: 2026-11-12

### D-2 · One ground for everything
The 2D elevations, the 3D view and the sun analysis all use `settings.groundSource`; the 3D view mode only picks which mesh is drawn.
Why: the owner chose it, so the three always agree.
Since: 2026-11-12

### D-3 · The site scan is kept in IndexedDB, never in the `.plants` file
The project stores only the scan's file name and placement.
Why: the test scan is 258 MB; zipping it into every save would make Save take tens of seconds.
Since: 2026-11-12

### D-4 · View state never goes in the project
View rotation, theme and folded sections stay in the browser; the 3D camera and the inspector state live in the store.
Why: looking around must never change the design or the undo history.
Since: 2026-11-12

### D-5 · The 3D view, scan loaders and splat renderer load on demand
They stay out of the 2D bundle: `@sparkjsdev/spark` is imported only by `src/lib/render/splat/spark.three.ts`, which only the lazily loaded `SplatPlants.tsx` uses.
Why: so the 2D app doesn't grow.
Since: 2026-11-12

### D-6 · One UI stack: Tailwind v4, Radix (`radix-ui`), Motion and Lucide
The shadcn-style wrappers in `components/ui/` are written by hand; don't use the shadcn CLI.
Why: the owner chose to migrate everything to one stack, and without the CLI nothing is generated that isn't used.
Since: 2026-11-25

### D-7 · Old panel styles stay in `@layer legacy` until the panel is next touched
When you change a panel, convert it to Tailwind utilities. The layer order is declared before `@import "tailwindcss"`, so utilities always win.
Why: so the new stack could land without rewriting every panel in one change.
Since: 2026-11-25

### D-8 · The AI picture pass uses a local ComfyUI with built-in nodes and single-file checkpoints only
The graph targets SDXL-family checkpoints and has never run against a real ComfyUI; FLUX.2, Z-Image and Qwen ship as separate files and need a graph that isn't built.
Why: nothing has to be installed inside ComfyUI.
Since: 2026-11-14

### D-9 · Picture repairs go to the Final layer only
"AI, as returned" is never edited, and running the AI pass again discards repairs.
Why: it keeps the comparison between the raw and the final picture honest.
Since: 2026-11-14

### D-10 · Each plant species has one frozen splat model, shared by the 3D view and pictures
Why: so plants can't change between renders (`docs/genai-render-plan.md`, top section).
Since: 2026-11-14

### D-11 · Object descriptions and photo references live in a side table keyed by object id (`looks.ts`)
They are not project fields.
Why: no schema change until there is a UI to edit them.
Since: 2026-11-14

### D-12 · A linked tree's height is trunk height + 1.05 × canopy width
Set by `canopyHeightRatio`, not taken from or clamped to the species' height range.
Why: the owner's rule: an 8 ft canopy is 8 ft tall, "nearly 1:1, could be slightly higher".
Since: 2026-11-12

### D-13 · The context bar has no exit animation
Why: a fading bar kept catching clicks.
Since: 2026-11-25

### D-14 · Placements snap to a 2 in grid
Code (`DEFAULTS.snapStepM`), SPEC, unit tests and the save migration all use 2 in; "3 in" in the old decision heading was a mislabel.
Why: Stephen confirmed 2 in (Q5, 2026-12-02).
Since: 2026-12-02

### D-15 · A render-lab prompt may carry one size number, taken from the plan
It exists so the image has the right proportions; the plan, never a model or prompt, decides how big a plant is. No size ranges.
Why: Stephen chose to keep it (Q3, 2026-12-02).
Since: 2026-12-02
