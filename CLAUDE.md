@AGENTS.md

# CLAUDE.md — agent handoff

Local single-user web app for planning a home orchard: draw planting zones, structures, areas, paths and grape vine rows; place fruit trees; live spacing rules, sun heatmap (with terrain shadows), layout optimizer, 3D viewer, site scan import, simple terrain modeler, JSON export.

**Read in this order:** `DESIGN.md` (the interface: names, layout, select-then-move, tokens, stack; `DESIGN_old.md` is the previous version) → `SPEC.md` (what the app does, v2.4 = as built) → this file (how to work here) → `DECISIONS.md` (why things are the way they are; append to it).

## Owner
Stephen. Fairly new to software engineering: explain unfamiliar tech briefly, keep answers concise and direct, no flattery. He uses the app on Windows; project lives at `D:\Vibe Coding\FullyGrown`. The project is in git (a public GitHub repo).

## Commands
```
npm install
npm run dev         # http://localhost:5173
npm test            # Vitest unit tests (tests/)
npm run e2e         # Playwright browser tests (e2e/) — needs `npm run dev` running on 5173
npm run typecheck   # tsc --noEmit
npm run build       # typecheck + production build
npm run fetch-site  # regenerate src/data/site.json (needs network + scripts/site.config.json)
```
Node 20.19+ / 22.12+. Stack: Vite 8, React 19, TypeScript strict, Zustand 5 + Immer, Tailwind v4 + Radix (`radix-ui`) + Motion + Lucide for the UI, three.js via @react-three/fiber (3D view, lazy-loaded).

## File map
```
src/
  types.ts              data model (schema v5)
  store.ts              Zustand store: project, selection, undo (snapshots, cap 200), panel tab, preview layout,
                        useDisplayProject (project + previewed layout + gap fill), viewMode/ground3d, cam3d,
                        ground (current height grid), modelObj/scanTop (loaded scan), scrubbing flag
  hooks.ts              sun-analysis hook (worker, debounce, progress), useGround, useSiteModel, importModelFile
  App.tsx               layout; inspector tabs Details | Layers | Sun | Arrange (panel ids properties|layers|sun|optimizer),
                        Settings dialog, phone bottom sheet
  data/
    species.json        ALL plant numbers, with sources/estimates
    site.json           location + climate summary
    index.ts            SPECIES / SPECIES_MAP / TREE_SPECIES (mutable; custom plants merged by syncCustomSpecies)
  lib/
    config.ts           DEFAULTS (non-plant app defaults), DEFAULT_WEIGHTS
    units.ts            ft()/m conversions, imperial parse/format
    geometry.ts         paths → polylines, distances, point-in-polygon, bezier flattening
    offset.ts           clipper-lib wrappers: offset, union, difference, intersect, circlePolygon
    rules.ts            hard rules (§9 of SPEC); zoneArea merges zones
    warnings.ts, mute.ts horticultural warnings; per-species muting (chill, frost)
    trellis.ts          vine count / even spacing / positions
    plants.ts, icons.ts names, icons (generic icon for custom plants)
    factory.ts          new objects, defaults, duplicate, AREA_NAMES, resolved styles
    fill.ts             gap-fill planting beds
    capacity.ts         roomLeft(): extra 7 ft trees + longest new vine row
    ground.ts           height grids (rasterize), groundAt, object base heights, path profile, terrain horizon
    terrain.ts          terrain faces: welded points, slope, extrude edge
    model.ts            scan import (FBX/GLB), its height grid + top-down image, placement, match-to-background
    scene3d.ts          3D helpers: plan↔world, bounds, sun, presets, fly-to, draped geometry, label fade
    optimizer/          simulated annealing per zone (optimizer.ts)
    sun/                solar.ts (suncalc), primitives.ts, shadows.ts, analysis.ts, canopy.ts (canopy sample directions), path.ts (sun chart)
    persistence.ts      .plants zip, IndexedDB autosave + backups, migrate()
    export.ts           Unreal / Web JSON export
  workers/              sun.worker.ts, optimizer.worker.ts (Comlink)
  components/           Canvas.tsx (SVG plan, tools, snapping, point editing, scan image), Scene3D.tsx (three.js
                        view over the canvas), Properties (Details), GettingStarted, ObjectsPanel (ObjectsList), OptimizerPanel
                        (Arrange), SunPanel, ViewPanel (Layers + GroundPicker), ModelPanel, icons.tsx (line icons), SettingsPanel, StatusStack, AreaLabel, CustomPlantDialog,
                        Toolbar (Add rail, TOOL_INFO names), TopBar, inputs.tsx (LenInput/NumInput drag-to-adjust, Section, Toggle)
  assets/icons/         hand-authored species SVGs
tests/                  Vitest (*.test.ts, helpers.ts)
e2e/smoke.spec.ts       Playwright
docs/plant-research.md  sources/reasoning for species.json
scripts/                fetch-site-climate.ts (site.config.json is git-ignored: holds the address)
```

## Rules for changes
- **No plant numbers in code.** They live in `species.json` (with a source or listed in `estimates`) or in user-defined plants. Non-plant defaults go in `lib/config.ts`.
- **Meters and degrees internally; display imperial** via `lib/units.ts`. Plan frame: x right, y up. `northAngleDeg` is clockwise from plan +Y and only affects sun math. View rotation is display-only (localStorage), never in the project.
- **Changing the saved data format** = bump `schemaVersion` in `types.ts`, add a step to `migrate()` in `persistence.ts`, add a test. Current version: **5**. Autosave restores go through `migrate()` too.
- **Rule tolerance:** rules pass within 1.5 in (`ruleToleranceM` in `lib/config.ts`, used as `EPS` in rules.ts); messages show feet to 2 decimals. A single zone uses its raw polygon (union rounding caused false violations).
- **Labels:** tree labels are the common name with no numbers ("Reed Avocado", "Grape Vine").
- **Names and interaction:** use the DESIGN.md vocabulary in the UI (Garden area, Building, Lawn & beds, Grape row, Ground shape, Arrange, Keep in place, Already planted); code keeps the old type names (zone, structure, area, trellis, terrain, optimizer). Selecting and moving must stay identical in Plan and 3D: press selects, drag moves only selected things.
- **New controls:** build with Tailwind utilities and the `components/ui/` pieces (`Btn`, `Segmented`, `Surface`, `Tip`, menus); colors only through the tokens in `styles.css` (`bg-surface`, `text-fg-2`, `bg-accent` …). Essentials visible, the rest in a `Section`; on/off = `Toggle`; keep `data-testid`s stable (e2e relies on them).
- **Number inputs:** use `LenInput` / `NumInput` from `inputs.tsx` (they have drag-to-adjust built in); pass a sensible `step`.
- **UI stability:** the owner notices controls that move. Keep summaries/labels constant-size; reserve space for conditional links/checkboxes instead of inserting them.
- Existing foliage (`ignoreRules`) is skipped by every rule on itself but is an obstacle for everything else.
- Trees/vine rows: `locked` is the only optimizer control (`includeInOptimizer` stays true for them).
- Use `clipper-lib`, not `clipper2-js` (wrong offsets). `suncalc` 2.x returns degrees, azimuth from north.
- **Heights:** never assume z = 0. Use `lib/ground.ts` (`plantBase`, `structureBase`, `trellisZ`, `pathProfile`, `groundAt`) with `store.ground`; the sun worker gets the ground as data.
- **3D view:** plan-frame things go inside the one group rotated to Y-up in `Scene3D.tsx`; the scan sits in the world directly. Geometry through `useGeometry` (disposed). A material that gains a `map` later must be keyed (three doesn't recompile it). No DOM labels, nothing fetched at runtime except the plant library (`public/splats/`, same origin; see SPEC §13.1.1).
- When the behavior changes: update `SPEC.md` and add a dated entry to `DECISIONS.md`. Apply doc edits with checks (fail if the old text isn't found) — a stale copy once wiped two rounds of docs.

## Verifying a change
1. `npm run typecheck` and `npm test` (172 unit tests in 23 files).
2. `npm run e2e` starts the dev server itself if none is running on 5173 (11 tests; 3D tests need WebGL — headless Chrome falls back to SwiftShader).
3. For anything visual, take a Playwright screenshot and look at it.
4. `npm run build` before handing off.

## Plant models and pictures (2026-11-14)
- Plan and status: `docs/genai-render-plan.md` (top section governs), file map: `src/lib/render/README.md`. Library scripts: `scripts/splat/README.md`.
- `src/lib/render/**` is pure TypeScript (no three.js, no DOM) except `*.three.ts`. Only `SplatPlants.tsx` may import `@sparkjsdev/spark`, and it must stay lazily loaded.
- Plant sizes always come from the plan; a model or a prompt never decides how big a plant is. No size ranges in prompt text.
- Picture studio: `components/PictureStudio.tsx`, `lib/render/comfy.ts` (graph + client), `lib/render/pictureStore.ts` (IndexedDB). ComfyUI setup: `scripts/comfyui/`. The AI pass has only been run against a stand-in, never a real ComfyUI.
- Identity images for the library: `scripts/render-lab/` (`npm run lab:generate`, `npm run lab:review`; README there). Shared look in `style.json` (versioned), per-plant text in `out/<plant>/state.json`. Service adapters in `providers.ts` were written from vendor docs on 2026-11-16, not yet run with real keys.
- Browser-only code never run: `SplatPlants.tsx`, `PictureTaker.tsx`, `splat/spark.three.ts`, `guides.three.ts`.

## Known loose ends
- DESIGN.md "Not done in this pass": touch gestures on the plan (pinch/two-finger pan), first-run sample garden, real icon set.
- Next phase candidates (SPEC §13.4–13.5): 2D shadow outlines and the optimizer on the ground; stair tally/steepness warnings; JSON export with ground heights; depth/ID mask output.
- The scan file lives only in the browser's IndexedDB (one slot). `Assets/<house-scan>.fbx` is the test scan (258 MB; don't load it in unit tests).
- `src/components/BottomBar.tsx` on the owner's copy is dead code (replaced by the tabs); safe to delete.
- `PlantingZone.optimizer.counts` is unused since v3 (kept so old files load).
- `npm run fetch-site` has never run successfully (no network in the build environment); site.json is the provided one.

## Open questions for the owner (also SPEC §19)
1. Mulberry cultivar: shown as "Everbearing Mulberry" (usually *M. alba × rubra*) but species.json numbers are *M. nigra*.
2. Citrus rootstock (sizes assume semi-dwarf).
3. Review `estimates` fields in species.json.
4. Structure height default (15 ft for decks and buildings alike).
5. Vine zone-edge clearance is now measured from the wire (owner's call, 2026-11-13).
