# Decisions history

Moved here from `DECISIONS.md` on 2026-12-01 and unchanged below this note. The rules in force are in `DECISIONS.md`; this file is the dated record of why the app is the way it is, and nothing new is added to it.

Choices made where the spec was ambiguous, plus deliberate deviations. This is the history of *why*; `SPEC.md` v2.3 (2026-11-12) describes the current app and already includes everything below. Section numbers in entries before 2026-11-12 refer to SPEC v1.1.

## Deviations from the spec

- **Geometry library (§3):** `clipper-lib` instead of `clipper2-js`. `clipper2-js` 1.2.4 returned wrong polygon offsets in testing (round joins bulged inward, areas were off). `polygon-clipping` has no offset operation. The library is only used for the dashed overhang envelope; all rule checks use direct distance math.
- **Rules engine re-evaluation (§9):** every plant is re-checked on every change instead of using a spatial hash and a 16 ms debounce. At this scale (tens of plants) a full pass takes well under a millisecond, so the extra machinery was not worth it. Revisit if plant counts reach the hundreds.
- **`WalkPath.style` renamed to `pathStyle` (§5):** the spec's `WalkPath` has `style: PathStyle`, but it also inherits `style: Style` (color overrides) from `BaseObject`. One field can't be both. The JSON export still writes it as `style`.
- **`BackgroundImage.locked` added (§5, §8.7):** the spec asks for "locked by default after alignment" but the type had no field for it.
- **Export shape points are full 3D points (§16):** `{x, y, z}` instead of `{x, y}`, so the same axis conversion applies to plants and shapes in both presets (in the Web preset the ground plane is X/Z).
- **Bed sun hours (§11.5):** flower bed / groundcover sun is the mean of the ground-level heatmap (z = 0.05 m) inside the area, not a separate pass at 1 ft height.
- **suncalc 2.x:** returns degrees with azimuth clockwise from north (older versions used radians from south). `src/lib/sun/solar.ts` is written for 2.x and covered by tests.

## Changes after v1 (requested 2026-11-12)

- **Planting zones replace the property boundary.** `Project.boundary` became `Project.zones` (schema version 2; v1 files and autosaves migrate automatically: the old boundary becomes "Planting zone 1"). All zones are merged into one outline: a trunk must be inside it, and trunk setback / canopy overhang are measured from that merged outline. Edges shared by two touching zones are therefore not treated as property lines. Spacing rules stay project-wide. *(Assumption — the owner didn't specify.)*
- **Per-zone optimizer preferences:** each zone stores its own priority weights, species counts and shrink-to-fit. The optimizer runs on one zone at a time: movable trees whose trunk is in the zone and movable trellises whose midpoint is in the zone. Everything else is a fixed obstacle. The old "draw a region" option was removed, since zones do the same job. *(Assumption.)*
- **Trellis clearance:** new project setting `trellisGapM` (default 8 ft) plus a per-trellis override. The tree-to-trellis rule uses only the trellis value (a tree's own gap override no longer applies to trellises), so a trellis can allow trees closer than the tree-to-tree gap.
- **Trellises in the optimizer:** "Optimizer may move it" is now available on trellises (default still off). With "Optimizer may rotate it", a straight trellis is placed on absolute plan headings in 45° steps (0/45/90/135°); a curved trellis may turn to any angle. Moves are rigid, so length and shape never change. Moving trellises are scored for sun (grape needs, at the top of the foliage) and shade the trees in the sun score; they are not counted in winter shading, water grouping or spacing scores.
- **New trellis rules:** foliage may not overlap a structure footprint or another trellis's foliage. These were needed so the optimizer can't put a trellis through the house, and they show as violations when drawing too.
- **View rotation:** a view-only setting (slider + typed degrees, under the compass). It is stored in the browser, not in the project, so it never changes the design or the undo history. The compass shows north as it appears on screen; arrow-key nudges, Shift-constrained drawing and box-select follow the screen axes.
- **Status icons:** the single amber warning badge was replaced with a vertical stack at the upper right of each tree: sun (always shown: green = at or above the species' ideal hours, amber = between minimum and ideal, red with a ring = below minimum, gray = not computed yet), then one amber icon per warning type (chill, frost, pollination, water, size), then pruned-to-fit and locked. Hover any icon for detail. *(Assumption — the owner didn't pick the contents.)*

## Changes requested 2026-11-12 (second batch)

- **Fill gaps (Optimizer tab, per zone):** turns leftover space into curved beds. Free space = zone minus every canopy, structure, trellis foliage, path and user-drawn area, each grown by a clearance (default 1 ft, walking room). Then a shrink-and-regrow by half the minimum width (default 3 ft) removes anything narrower and rounds the outlines. Beds can't have holes, so a bed that would surround a tree is split with a 1 ft gap. Pieces averaging 6+ h/day of sun on the current heatmap become **vegetable gardens** (new area type), the rest flower beds (sun need set to part/shade to match). Without a heatmap yet, everything is a full-sun flower bed. *(Assumption: veg vs flower by sun.)*
  - Toggling on fills the current design right away; toggling off removes only auto-filled beds. While previewing layouts, each preview shows its own fill, and applying a layout keeps it. Auto-filled beds are normal areas you can edit; they are marked and get replaced by "Refill now" or by applying a new layout. "Keep as my own" on a bed stops it being replaced. Beds don't update by themselves when you move a tree by hand.
- **Names:** UI uses common names from a new `displayName` field in species.json ("Everbearing Mulberry", "Reed Avocado", …). New trees are labelled with that name and no number; trees that already exist keep their old labels. Note: "Everbearing" mulberries sold in nurseries are usually *Morus alba × rubra* hybrids, not black mulberry (*M. nigra*); the size/chill numbers in species.json are still the black-mulberry ones.
- **Default sun period is now Annual average.** Existing projects keep the period they were saved with.
- **Right-panel tabs:** Properties | View | Sun | Optimizer. View holds view rotation, grid, grid spacing, labels and the background image. Sun holds the analysis period, heatmap, shadows-at-a-moment and a results table. The bottom bar and the top-bar toggles are gone. Selecting something on the plan switches View/Sun back to Properties.
- **Muted warnings:** chill and frost warnings can be muted from a tree's properties; muting applies to every tree of that species. The list (with Unmute) is in Settings (Properties tab with nothing selected). Frost was included because it is the same kind of site-wide, species-level fact. *(Assumption.)*
- **Heatmap under trees:** cells under a canopy show that tree's canopy sun hours instead of the ground in its own shade. Bed sun hours still use ground values.
- **Structures are opaque:** a white backing sits under the structure fill, so its opacity tints over white instead of showing the background photo through.
- **Arrow keys:** pan the view when nothing is selected (Shift = bigger steps); nudge the selection otherwise.
- **Labels:** canopy size under each fruit icon; each area shows a type icon with width × length (smallest enclosing rectangle) and square footage at its roomiest point (hidden when too small on screen; hover the area for its size).
- **Fix:** autosaves in the old format are now converted when restored (previously only opened files were).

## Changes requested 2026-11-12 (third batch)

- **Rule tolerance:** hard rules pass within 1.5 in (`ruleToleranceM`; anything smaller is surveying noise), and a single planting zone's outline is used as drawn. Rule messages show two decimals, so a real near-miss reads "2.98 ft; needs 3.00 ft" instead of "3.0 ft; needs 3.0 ft".
- **Canopy size** moved under the tree's name (shown with labels).
- **Optimizer confirmation** now says how many locked objects in the zone stay put, plus any that are not set to move.
- **Gap-fill maximum size** (default 6 ft, any direction). A bed whose smallest enclosing rectangle is longer than that is cut across its long direction into k pieces with a stepping gap between them. Cut positions are chosen (binary search on the area profile along that direction) so every piece has the same area after the gaps; each piece is re-rounded and checked again. If minimum and maximum conflict, no piece is ever made narrower than the minimum (the maximum may then be exceeded slightly). The smallest bed kept is one minimum-width square.
- **Heatmap on → plants gray:** canopy circles and trellis foliage turn gray while the heatmap shows; fruit icons keep their colors.
- **Grape vines:** new trellises are named "Grape Vine". The name, vine count and total length show below the trellis.
- **Heatmap under canopies (revised):** each cell under a canopy samples the canopy surface directly above it, ignoring that tree's own shade but including shade from everything else (other canopies let light through at their density). A canopy shaded on one side by a building or another tree now shows that side darker. Bed sun hours still use ground-level values, also under canopies.
- **User-defined plants:** "+ New plant…" in the palette. The owner enters name, color, canopy widths, height range, sun needs, water, chill hours, cold limit, frost tender, warmth preference, and evergreen/deciduous with leaf-off months. Plants get a generic fruit icon in their color. They are stored in the project (`customSpecies`), not in species.json, and can be edited, or deleted when no tree uses them. Pollination is assumed self-fertile and there are no harvest windows. *(Assumption: which fields to ask for.)*

## Changes requested 2026-11-12 (fourth batch)

- **3 in placement grid:** with "Snap placements to grid" on (Settings), pen points, dragged points, trees, the datum and dropped plants land on multiples of the snap step (default 2 in; saved files holding the old 3 in default are migrated). Shapes move by whole steps. Optimizer results are snapped too: each tree / vine row tries the nearest grid points and keeps one only if it adds no rule shortfall. The display grid (1 ft / 5 ft) is unchanged.
- **Vine rows highlighted like trees:** a rule violation draws the red rotating dashed outline around the whole foliage band; selection outlines the band in blue.
- **Generic fill beds:** auto-filled beds are a new area type, "Planting bed", with no sun requirement (no flower/vegetable split).
- **Vines keep structure clearance:** trellis foliage edge to a structure must be at least that structure's clearance (default 10 ft, same as trees). This replaces the old "no overlap" check for structures; foliage of two trellises still must not overlap.
- **Optimizer leaves room:** the "Even use of space" priority (which pushed trees apart) is replaced by "Leave room for more trees" (default 7/10). It scores the share of positions where one more 7 ft-canopy tree could still stand. Tucking trees against zone edges and each other keeps that high. Old projects convert automatically.
- **Room left:** for the current design and every layout, the panel shows how many more 7 ft trees fit (greedy packing from several corners on a 6 in grid, keeping every rule) and the longest new straight vine row (0/45/90/135°, keeping vine setback, overhang, tree clearance, structure clearance and other rows) with its vine count. Auto-filled beds don't count against it.
- **Point editing in the Select tool:** a single selected shape shows its points; drag a point to move it, double-click an edge (away from existing points) to add one, Delete removes the selected point, double-click a point toggles corner/smooth. The Edit points tool (A) still works and selects shapes without moving them.
- **Alt-drag duplicates anything:** trees, structures, vine rows, areas, paths and zones.
- **Selecting an object always opens the Properties tab** (leaving any optimizer preview).
- **Locked only:** trees and vine rows have a single "Locked" control (optimizer leaves it). Schema version 3: anything previously set to "optimizer may not move it" becomes locked. New vine rows start locked (they used to start "not movable"). Areas and paths keep "No trunks here". Lock no longer shows on objects the optimizer never moves (zones, structures, areas, paths).
- **Optimizer panel redesign:** it works on the unlocked trees and vine rows already in the zone (the species-count list is gone; species and number never change). Order: summary with room left → Generate → results (chips to flip between Current and each layout, one detail card with score, room left, priority bars, pruned / didn't fit, Apply / Discard) → "Fill gaps" toggle → collapsed Settings (priorities, shrink-to-fit, bed sizes).

## Existing foliage ("Ignore rules", 2026-11-12)

- A tree's "Ignore rules (existing foliage)" toggle marks a plant that is already on site. It may sit anywhere (also outside every zone), never shows a violation or warning, is never moved by the optimizer (even if unlocked), and is drawn black (dashed outline, plain foliage icon, no status icons). Turning it on also locks the plant.
- Everything else still keeps its distance from it: trees use the normal canopy gap (flagged on the tree), vine rows use their tree clearance (flagged on the vine row), the optimizer and "room left" treat it as an obstacle, gap-fill beds go around it, and it still casts shade with its species' size and density.
- Its species still sets its size and shade. It is ignored for neighbours' mixed-water warnings, but still counts as a pollination partner. Export adds `"existing": true`.

## Interface redesign, heatmap under trees, Arrange keeps every tree (2026-11-12, late night)

- **Redesign (owner: "approachable … a 75-year-old gardener could pick it up"):** see `DESIGN.md` for the analysis and the new layout. Done while the owner was away; choices made without review: plain names (Garden area, Building, Lawn & beds, Grape row, Ground shape, Arrange, Already planted, Keep in place), four inspector tabs (Details · Layers · Sun · Arrange; View + Objects merged into Layers), Settings as a ⚙ dialog instead of "deselect everything", Getting started checklist when nothing is selected, folded sections that remember their state (localStorage), switches instead of checkboxes, green accent, 14 px base text, phone layout under 760 px.
- **Edit points tool removed:** Select already edited points. Delete removes the selected point if one is selected, else the selection.
- **Select first, then move — Plan and 3D alike.** Plan used to select-and-drag in one gesture; 3D required selecting first (orbit drags moved trees). The 3D rule won: one rule in both views, and no accidental moves. 3D can now move any selected object and drag any selected shape's points (round handles), with an arrow handle for raising/lowering path and ground-shape points. Ground shapes don't drag as a whole in 3D (you orbit over them).
- **Heatmap under trees:** not a math bug. Cells under a canopy deliberately showed the sun on that tree's *top*, which is above the neighbours' shadows, so every tree read as a bright spot on what looked like a ground map. Now the default is ground sun everywhere (a tree shows its own shade); the canopy-top view is an option. Both come from the same run.
- **Arrange never removes a tree.** Trees it can't fit stay at the best spot found and are listed as "Too crowded" (red in the plan). Previously they were left out of the applied layout.
- **Tests:** e2e tests open every folded section through a localStorage test hook (`__all`), and select before dragging.

## Ground, terrain model, display options (2026-11-12, night)

- **One ground for everything** (`settings.groundSource`), chosen by the owner: 2D elevation boxes, 3D and the sun analysis always agree. The 3D view mode only picks which mesh is drawn; the heatmap is projected onto whichever mesh is shown, so a terrain-model analysis can be read on the scan and vice versa.
- **Heights come from a grid, not ray casts against the mesh.** The scan (250k triangles) is rasterized once into ≤ 600 × N cells keeping the highest surface; placement is applied at lookup, so moving or rotating the model costs nothing. The terrain model is rasterized the same way (cheap). The grid travels to the sun worker as plain data.
- **Terrain shadows by horizon tables**, not ray marching per sample: per cell, the highest ground angle in 64 directions (steps growing 5 %, 120 m range), then a lookup per sun position. Cached per position and ground in the worker.
- **The scan's ground is its top surface** (a DSM): roofs and canopies included. That is what blocks the sun, but it also means things default to roof height inside a building's footprint: structures default to the lowest ground on a ring 1 ft outside, trees use their override when the scan is wrong under them, path points can be pinned (blend to neighbours rather than replace the whole profile).
- **Terrain faces are ordinary shapes** (`kind: 'terrain'`, a PenPath with `Anchor.z`) so drawing, point editing, snapping, undo, delete and the Objects list all work unchanged. Shared points are "welded" by position (1 cm), not by a shared-vertex table; moving a whole face detaches it.
- **Extrude edge = Out + Down** (with the slope shown) rather than a slope angle: the owner described "extrude an edge and move it down".
- **2D shows the scan from above** (owner's choice): rendered once per loaded file, unlit, drawn under the plan with the model placement.
- **Objects tab** doesn't jump to Properties on selection (it's for finding things); double-click opens Properties.
- **3D camera is remembered in the store** (not in the project) on orbit end, after animated moves and when leaving 3D. First entry frames the plan, not the whole scan.
- **Trunk reaches into the canopy** (60 % of the vertical semi-axis): the faceted icosahedron's lowest faces sit above the true ellipsoid bottom, so a trunk ending at the ellipsoid bottom left a gap. Display only.
- **Blank override boxes drag from the value in effect** (`LenInput fallback`): before, a blank tree base elevation couldn't be dragged.
- **Docs incident:** SPEC/DECISIONS/CLAUDE.md lost the Phase 4a/4b sections when a stale copy was written back (2026-11-12 evening); restored in this entry's change. Doc edits are now applied with checks that fail if the text to replace isn't found.

## 3D fixes after first use with the scan (2026-11-12, evening)

- **Background image was upside-down in 3D.** Textures made from `ImageBitmap` ignore `texture.flipY`; UVs account for it.
- **Scan rendered nearly black.** The FBX's vertex colors average 4 % gray (40 % fully black) and three's FBXLoader multiplies them into the texture; the file also has no normals. Imported scans always get a texture-only, flat-shaded `MeshStandardMaterial` (roughness 1).
- **Flat ground and the photo are hidden in 3D while a ground mesh is shown;** both cut through a sloped mesh. Empty-space clicks clear the selection through `onPointerMissed`.
- **Labels fade with distance** (full ≤ 50 ft, 40 % size fading to gone at 150 ft).
- **Drag-to-adjust in every number box** (one hook in `inputs.tsx`); the store's `scrubbing` flag makes edits skip history after one checkpoint (dropped again if nothing in the project changed). `NumInput` is a text box so browser spinners don't fight the drag.

## Canopy proportions, 3D drag, site model import (2026-11-12, later)

- **Linked tree height = trunk + 1.05 × canopy width** (`canopyHeightRatio`), not interpolated from or clamped to the species' height range. Owner: an 8 ft canopy is 8 ft tall, "nearly 1:1, could be slightly higher". Changes shadows, heatmap and export height for every linked tree.
- **3D: a tree moves only when it was already selected** (orbit drags that started on a tree kept moving it). 2D unchanged.
- **Site model file lives in IndexedDB, not in `.plants`** (the test scan is 258 MB; zipping it into every save would make Save take tens of seconds). The project keeps file name and placement.
- **Model loaders are imported on demand** so the 2D bundle doesn't grow. **FBX unit scale is not applied** by three's FBXLoader (the test file says cm but its vertices are meters): the Units select is the owner's call; Match background image sets the scale anyway.

## 3D viewer — Phase 4a (2026-11-12)

- **Phase 4 was split:** viewer first, then import, then ground/terrain.
- **Overlay, not a replacement:** the 3D view sits over the 2D canvas, which keeps the keyboard shortcuts and its zoom.
- **Light follows the Sun tab's scrubber** even when 2D shadows are off: it's the app's only time control.
- **Labels are canvas sprites:** drei `Html` warns on every change under React 19 and drei `Text` downloads a font (the app must not make network requests).
- **Grid is a ground texture,** not `gridHelper` lines (lines don't receive shadows).
- **Leaf-off canopies cast no shadow in 3D** (three.js shadows are binary); the analysis still uses `shadeDensityLeafOff`.
- **Tree drag snaps to the placement grid** like a palette drop.
- **Tests:** unit tests pin `TZ=America/Los_Angeles` for scrubber math; Playwright runs 3D with SwiftShader and drives it through `window.__view3d` (plan point → canvas pixel).

## Vine spacing, vine edge clearance, steadier panels (2026-11-12)

- **Even vine spacing:** a trellis still holds floor(length ÷ spacing) vines, but they are spread over the whole length (each gets length ÷ count, a bit more than the set spacing when the length isn't an exact multiple). Properties show the actual spacing.
- **Vine clearance from zone edge** (Settings, default 3 ft): the vine foliage edge must stay at least this far inside the planting zone outline, along the whole row. This replaces the old vine rules (vine trunk setback + foliage overhang). *(Assumption: measured from the foliage edge, not the wire.)* Room-left and the optimizer use the same rule.
- **Layout stability:** the Optimizer summary always shows the current design's room left, so the layout arrows don't move when flipping between Current and layouts. Checkbox rows use fixed labels (no text that changes next to the box), and "reset" links keep their space when hidden.

## Garden areas, 3D snapping, camera, stairs, roses, smaller saves (2026-11-13)

- **Garden areas no longer follow the scan by default.** A tree canopy in the scan under an area counted as its "ground", giving false sun. The area is now a straight-edged surface through its points (`Anchor.z` snapped in 3D, else the ground under the point), used for its 3D outline and as the heatmap sample height inside it. Per area switch *Follow the 3D scan surface* (`conformToModel`) restores draping. No schema bump (optional fields; existing files get the new default). Trees and vine rows still stand on the project Ground, which can differ from the area's surface; point snapping is the way to make them agree. *(Assumption: the owner's "draw points should snap" means snapping in the 3D point drag.)*
- **3D point drag snaps to camera-visible faces**, not to the height grid from above: ray from the pointer against the scan / terrain meshes (throttled to ~30/s; no BVH library, a 250k-triangle scan is ~tens of ms per ray). First face hit wins, so points can go under eaves. Ground-shape points keep the old plane drag (they are the mesh). On a hit the grid snap is skipped (the point sits exactly on the face).
- **Grape clearance from the zone edge is measured from the wire** (trunks, posts, spline), not the foliage edge. Resolves open item 6/§19 #5 the way the owner described it. Room-left uses the same rule.
- **Stairs extrude into steps in 3D:** ~6.5 in risers (`stairRiseM`), step count from the path's height change, equal treads over its length; a flat stair is one slab. Steps cast shadows; the sun analysis still ignores paths.
- **Rose** (`garden_rose`): shrub, `trunkHeightM` 0.1 m, so the 2 ft trunk rule (for trees and grapes) does not apply. Sources in species.json; numbers marked as estimates there need the owner's review (size, cold tolerance, leaf-off).
- **3D opens on the selection** (or the object just placed/drawn, once), and the user's orbit/pan/zoom cancels a camera move in progress (OrbitControls `start`).
- **X / Y gizmo** (bottom right of Plan and 3D) and "X" / "Y" labels instead of "Across" / "Up" in Position.
- **Plan view:** the terrain model is hidden (outline only when selected or while drawing ground shapes). The scan's top-down image is rendered colorized and unlit as before, now re-rendered colored by height if the textured result is nearly black. *Not reproduced here (no browser in the build environment): check on the owner's scan.*
- **Sun map is a top-bar button** (`heatmap-toggle`), not a checkbox in the Sun tab.
- **Arrange never deletes anything the user placed** — checked by a test over every object kind. The only objects it removes are the auto-filled planting beds it created itself (`generatedBy`); *Keep as my own* detaches one.
- **Smaller saves:** the .plants file was 102 MB because of the 11560 × 4984 px background PNG (project.json is 25 KB). Backgrounds are shrunk to ≤ 4096 px WebP (alpha kept) on import and on Save, with `transform.scale` adjusted.

## Interpretations

- **Unreal axis mapping (§16):** `(X, Y, Z)_unreal = (plan y, plan x, elevation) × 100`. Unreal's Top viewport shows +X up and +Y right, so the plan looks the same there as in the app. **Web/three.js:** `(X, Y, Z) = (plan x, elevation, −plan y)`.
- **Edge length editing (§8.3):** in the Edit points tool, clicking an edge inserts a point (as the spec says), so edge length is shown and edited on the selected point as "Edge to next point". Editing it moves the next point along the edge.
- **Canopy slider shading (§6.3):** the slider runs from `minMaintainableSpreadM` to the top of `matureSpreadM`; the shaded part is the natural unpruned range (`matureSpreadM`).
- **Vine count (§8.5):** `floor(length / spacing + 0.01)`, spread evenly over the length. species.json stores 6 ft as 1.83 m, which would otherwise give a 42 ft trellis 6 vines instead of 7.
- **Trellis foliage vs zone edge (§9):** checked by sampling the trellis centerline every 0.5 m. Tree-to-trellis clearance is measured exactly to the flattened curve (0.05 m tolerance), not to a bounding box.
- **Snapping (§8.3):** grid snap uses the 1 ft minor grid. Shapes moved with the Select tool snap their movement to that grid; plants always drag freely.
- **Heatmap vs solid fills (§7.4, §11.4):** areas and paths are drawn at 45% opacity while the heatmap is on, otherwise their solid fills would hide it.
- **Time zone for the time scrubber (§11.3):** uses the computer's local time zone (including DST). The heatmap itself samples whole solar days, so it does not depend on the time zone. Sample dates use the non-leap reference year 2025.
- **Winter shading of structures (§11.5):** sampled on up to 12 points over each structure's footprint at half its height, counting shade from plants only.
- **Microsite score (§12.2):** warmth = closeness to a structure face that looks true south or west, fading out 6 m beyond the structure clearance distance `[DEFAULT]`. Warm-preference and frost-tender species score higher with warmth, cool-preference species lower.
- **Water grouping score (§12.2):** each tree is compared with its two nearest neighbors.
- **Frost warning (§11.6):** shown when the site record low is at or below a species' damage threshold, or for frost-tender species within 3 °F of it `[DEFAULT]`.
- **Optimizer runs (§12.4):** 6 annealing starts; the fast sun model uses ~2 days/month, hourly, 5 canopy points per tree (no ground grid needed because only canopy points are scored). Finalists are re-scored with weekly / 30-minute sampling. Re-running the optimizer starts pruned trees from their original size again.
- **Fewer than 3 distinct layouts (§12.4):** in small zones the 1.5 × gap diversity rule can leave fewer than 3 layouts; the list is then filled up to 3 with the next best ones even if they are similar.
- **Applying a layout with "Didn't fit" trees (§12.5):** those trees are left out of the applied design (they are listed on the layout card). Undo brings them back.
- **Hidden objects:** the `hidden` field exists in the data model but there is no UI for it yet.

## Not verified

- **`npm run fetch-site`** was written but could not be run in the build environment (no network access to the Census geocoder or Open-Meteo). The provided `src/data/site.json` is used as-is. The script's Utah chill-unit figure ignores negative hours; the method used for the provided value (327) is not documented, so a refresh may produce a different number.
- **[VERIFY] items left as provided:** vine spacing range (4–9 ft from species.json), Flora Gold chill hours (400), Sunset zone (24).

## Open items for the owner (from §19, unchanged)

1. Default structure height for deck vs building (currently 15 ft for every new structure; editable per structure).
2. Black mulberry cultivar (species.json assumes ~200 chill hours).
3. Review the `estimates` fields in species.json.
4. Citrus rootstock (sizes assume semi-dwarf).

## Sun map, vine shift, gizmo, lilac (2026-11-13, turn 2)
- **Heatmap reach:** the 3D overlay draws only from 1 ft above to 4 ft below the garden-area surface (float height map in the shader), so roofs and canopies above or below aren't painted with ground data.
- **Sun path in Plan:** equidistant sun chart (Jun 21, equinox, Dec 21 + hour lines, north-aware), on by default, toggle in Sun panel.
- **Vine rows:** Shift+release finds the nearest rigid translation that satisfies all rules (spiral search with a bounding-box prefilter), same as trees. Lock badge shown at the row midpoint.
- **3D gizmo:** four axis arrows per point (plan X/Y) project the pointer ray onto the axis line for 1 cm / 1 mm moves; vertical arrow extended to zone/area points (their stored z excludes the 8 cm display offset).
- **Lilac:** 'Lavender Lady' (Descanso hybrid). Sources disagree on chill (200-400 h vs 500+ h); the site has ~154 h, so a chill warning is expected.
- **Canopy heat (v2.7):** the ground map always shows shade under trees; the canopy gets its own colors on top (Plan: circle fill; 3D: per-facet colors on the ellipsoid), replacing the "Under trees show" switch. Facet values use 96 Fibonacci sample directions per tree instead of per mesh face, so the analysis stays pure TypeScript and independent of the three.js mesh (3D maps each facet to its nearest direction). A point counts only while the sun is on its side of the surface, so a canopy's north side reads low. Cost: roughly 5-10x the old 5-point canopy sampling.
- **Ignore spacing zones (v2.7):** interpreted as waiving all spacing rules (tree gaps, trellis gaps, structure clearance, setback, overhang, vine edge), not just tree-to-tree gaps; per zone, by where the trunk or the vine row's midpoint is. Easy to narrow if you want only some rules waived.
- **3D snap ignores overhead scan (v2.7):** raycast hits more than 2 ft above a garden area / lawn / bed surface are skipped; if nothing else is hit the point falls back to the level plane (the scan often has no ground under a canopy).
- **Gizmo only on the selected point (v2.7).**
- **Scanned trees vs modelled trees (sun):** the scan's heightfield is a top surface, so a cell under a scanned canopy saw "ground" overhead and got ~0 h. Scan samples inside a modelled plant's canopy (footprint x1.2, height band) are now ignored as terrain; the plant's own canopy (density, leaf-off months) shades instead. Horizon cache rows are keyed by the set of canopies, so moving any tree recomputes the rows.

## Plant models, Create a Picture, render library (2026-11-14)
Built while the owner was generating the first test splat; nothing here was run in a browser (no browser in the build environment), only typechecked, unit-tested and bundled.
- **Direction:** frozen splat plant models, one per species, shared by the 3D view and by pictures, so plants cannot change between renders (`docs/genai-render-plan.md`, top section).
- **New dependency:** `@sparkjsdev/spark` 2.4 (splat renderer for three.js). Loaded lazily, only when Plant models is switched on, so the rest of the app does not depend on it at run time. Run `npm install` once.
- **Runtime fetch:** the app now reads `public/splats/library.json` and the `.ply` files next to it (same origin, local files). This is the one exception to "nothing fetched at runtime" in the 3D view.
- **Uniform scale in the 3D view:** canopy width is matched exactly and the model keeps its proportions; the plan's height is not enforced. Reason: Spark can only stretch a shared model in its heavier "ext" format. The placement code can stretch up to 1.3x for pictures (`RENDER_DEFAULTS.splat.maxStretch`); unused so far.
- **Turn per tree:** a hash of the tree's id, so copies of one model do not look identical and a tree never changes between sessions. A re-created tree (new id) gets a new turn.
- **Simple shapes stay under the models** at opacity 0 (0.25 when selected) instead of being removed: selection, dragging and shadows keep working without new code paths. Splat models themselves cast no shadows; the simple shape's shadow stands in.
- **Grape rows are not drawn as models in the 3D view** yet (the scene builder supports vines; the view skips them until a grape model exists and the row's boxes can be hidden).
- **Create a Picture v0 photographs the on-screen canvas** rather than rendering off-screen: simplest way to get exactly what the view shows, including splats. Limits: resolution is capped by the view's size; the view visibly jumps through the cameras while it works. It waits 24 frames per picture for light, shadows and splat sorting to settle: a guess, to be tuned.
- **Light settings** use suncalc sunrise / solar noon / sunset in the computer's time zone, like the Sun tab. Frame shapes are 3:2, 2:3 and 1:1 [DEFAULT].
- **Stand-in models** are committed in `public/splats/` (11 files, 6.5 MB) so the switch does something before real models exist. Their leaf color is the species' plan color pulled toward green: not a likeness.
- **Up-axis detection** picks the direction whose bottom slice is narrowest (a trunk). Verified on rule-drawn trees only; a ball-shaped shrub or a splat with a ground disc can fool it (`--up` overrides).
- **Easy photo match:** hints are soft priors (stand point 2 m, direction 25 degrees, lens 26 mm-equivalent +-25 % without EXIF) and pins are assumed 40 px off at a 2000 px photo; a pin that disagrees with the rest is named and the camera is solved without it. All [DEFAULT], tested on synthetic photos only.
- **Descriptions and photo references** are a side table keyed by object id (`looks.ts`), not project fields: no schema change until there is UI to edit them. Meaning of a photo: Building = colors and style; Already planted tree = that exact tree; new plant = style only, sizes from the plan. A Building with neither gets one fixed generic house text.
- **Prompt change:** with a plain 3D base, buildings are now described by the generic house text (or the owner's words) instead of "plain, neutral walls".

## Picture studio and the AI pass (2026-11-14, evening)
- **"Plant models leaves the primitive trees":** checked in a browser; the switch works. What showed were the stand-in models, which look much like the simple shapes. No code change.
- **Verified in a browser this time** (built-in browser, test garden of three trees): plant models, Create a Picture, the studio, the before/after slider, marking a box. The AI pass and repair were run end to end against a **stand-in for ComfyUI** (fetch replaced in the page); they have **not** been run against a real ComfyUI.
- **ComfyUI, local, built-in nodes only.** Node names and inputs were checked against ComfyUI's current source (CheckpointLoaderSimple, LoadImage, VAEEncode, CLIPTextEncode, KSampler, VAEDecode, SaveImage, ControlNetLoader, Canny, ControlNetApplyAdvanced, ImageToMask, SetLatentNoiseMask). No custom nodes, so nothing to install inside ComfyUI.
- **Single-file checkpoints only** (SDXL family and similar). FLUX.2 / Z-Image / Qwen ship as separate model, text-encoder and VAE files and need another graph: not built.
- **Starter models:** SDXL base 1.0 + diffusers' SDXL Canny ControlNet (fp16). Chosen because they need no account and fit 16 GB easily, not because they are the best looking; a photo-tuned SDXL checkpoint can be dropped in.
- **Structure lock uses outlines (Canny) of the picture itself**, not the app's depth pass: no extra render pass needed. Depth from the 3D scene would hold layout better; later.
- **Dev-server proxy `/comfy` → 127.0.0.1:8188** with the Origin header removed (ComfyUI rejects requests whose Origin differs from its host). Works only under `npm run dev`; a production build has no proxy.
- **Short prompt for the pass** (`passPrompt`): view, light, species names. The long manifest prompt is kept for services that can read it; SDXL reads about 75 tokens.
- **One seed by default (1)** for every picture, for consistency across a set.
- **Repairs go to the Final layer only**; "AI, as returned" is never edited, so the raw / final comparison stays honest. Running the AI pass again discards repairs.
- **Trust map is not used in the studio yet:** with a plain 3D base no pixel is "kept", so Final = AI + repairs. The kept-pixel switch (`viewOf(..., 'discarded')`) applies once matched photos exist.

## Garden area size stats, Windows launcher (2026-11-25)
- **Zone Details show width/height (bounds), perimeter and area.** Bounds are along the plan's x/y axes, not the display rotation (rotation is display-only) and not the oriented size used on Lawn & beds labels. Computed from the flattened outline (`outlineStats` in geometry.ts); area via `formatArea` in units.ts (rounded sq ft).
- **`Start Fully Grown.bat`** at the project root: `npm install` if `node_modules` is missing, then `npm run dev -- --open` (Vite opens the browser when ready, on whatever port it got). `.gitattributes` keeps .bat files CRLF so cmd.exe parses them.

## Consolidated design and the new UI stack (2026-11-25)
- **DESIGN.md rewritten** from the owner's new brief (now `DESIGN_old.md` holds the previous interface doc) plus the owner's picks on three mockups: concept C (context bar, lenses, minimal chrome) with concept A's floating toolbars and right-click menu. Owner answers: keep the garden-green accent; heatmap, warning colors and plant icons unchanged; direct manipulation only on a selected thing, canopy resized only from its edge; migrate to one stack.
- **Stack:** Tailwind v4 + Radix (`radix-ui`, shadcn-style wrappers in `components/ui/`, no shadcn CLI so nothing is generated we don't use) + Motion + Lucide. Fonts are bundled (`@fontsource-variable`) to keep the "nothing fetched at runtime" rule.
- **Legacy CSS layer:** the old class rules for panel internals (Details sections, Sun, Arrange, Layers, Settings, dialogs) were kept in `@layer legacy`, recolored to the new tokens, instead of rewriting every panel today. Layer order `theme, base, legacy, components, utilities` is declared before `@import "tailwindcss"` so utilities always win. Convert a panel to utilities when it is next touched.
- **Details opens on selection** (DESIGN brief §4, and e2e relies on it) and the context bar sits above the selection too; "Details" on the bar toggles the panel (`inspector: 'auto' | 'closed' | 'pinned'` in the store, display only).
- **Sun and Arrange are "lenses"** in the bottom toolbar rather than tabs; Layers sits next to them. Pressing an open lens closes it (e2e adjusted: a second Layers click no longer re-opens it).
- **Top bar holds only** the Project menu, 2D | 3D and Export. Undo/redo/fit moved to the bottom toolbar; Settings and file actions into the Project menu; the Sun map switch into the Sun panel; the 3D ground choice into a chip shown in 3D.
- **Canopy edge handle:** `Drag` type `canopy` in `Canvas.tsx`; minimum 0.3 m (`DEFAULTS.minCanopyDragM`), 1 in steps, one checkpoint. Only appears on a single selected tree with the Select tool, so a tree can't be resized by accident.
- **Context bar hides while placing a tree** (it sat on the drop spot and swallowed the drop) and has no exit animation (a fading bar kept catching clicks).
- **Plant tray closes when a tree is pressed**, so the drop spot is never under the tray.
- **Compass, axis gizmo** moved bottom-right; sun legend bottom-left above the scale bar (the right side belongs to the panel).
- **Not done yet (DESIGN.md marks them):** 2D↔3D camera animation, first-run demo garden and tips, bottom-sheet snap points, pinch/two-finger gestures, dark theme for the plan canvas and some panel internals, 640/1024 breakpoints.
- **E2E:** helpers open the plant tray and scroll cards/boxes into view (the tray and the panel scroll inside floating cards); Settings is reached through the Project menu; 3D ground buttons need 3D open. Two tests already failed on main before this change (legend text "h/day", and the 3 in grid while the default snap step is 2 in); left as they were.
