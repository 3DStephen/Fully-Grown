# Fully Grown — Product & Technical Spec

Version 2.5 · 2026-11-13 · Owner: Stephen

This document describes the app **as built**. It replaces v1.1 (2026-11-11), which described the original plan. Where the build differs from that plan, the reason is in `DECISIONS.md`. Items marked **[VERIFY]** still need a cited source; items marked **[DEFAULT]** are starting values the owner can change.

---

## 0. How to use this spec

- The interface (layout, names, how selecting and moving works) is explained in `DESIGN.md`; this spec uses the same names.
- Read this first, then `CLAUDE.md` (how to work in the repo), then `DECISIONS.md` (history: why things are the way they are).
- Phases 1–3 and Phase 4 (3D viewer, site model import, ground and terrain model) are **built**. Phase 5 and the rest of the original Phase 4 list (§13.5) are **deferred**; they are documented so the design doesn't block them.
- When something is ambiguous, prefer the simplest behavior consistent with this doc and record the choice in `DECISIONS.md`.
- All plant/horticulture numbers come from `src/data/species.json` (or the project's user-defined plants), never hard-coded in logic. App defaults that are not plant data live in `src/lib/config.ts`.
- When behavior changes, update this spec in the same change.

---

## 1. Product summary

A local, single-user web app for planning a home orchard/garden. The owner draws planting zones, structures, areas, paths and grape trellises in a clean 2D plan, places fruit trees as circles, and the app:

- enforces spacing rules live (canopy gap, structure clearance, zone-edge setback/overhang, vine clearances),
- computes a sun-exposure heatmap including shadows from plants and structures,
- rearranges trees and vine rows to leave the most room for more fruit, and reports how much room is left,
- fills leftover space with small curved planting beds on request,
- exports plant data as JSON for Unreal Engine or a custom web app.

**Main goal:** fit the most fruit production and variety into the yard. The plan shows the **mature state only** (no growth timeline).

### Non-goals (for now)
- No auth, users, cloud, or multi-user.
- No runtime network/API calls (a one-time build-time climate fetch is allowed, §10).
- No fire-code logic, growth timeline, yield estimates, irrigation planning, or survey/bearing entry.

---

## 2. Phases

| Phase | Name | Status |
|---|---|---|
| 1 | 2D Core | **Built** |
| 2 | Sun analysis (geometric primitives only; no 3D viewer) | **Built** |
| 3 | Optimizer (+ gap fill, room-left metrics) | **Built** |
| 4a | 3D viewer | **Built** (§13.1) |
| 4b | Site model import (FBX / GLB) | **Built** (§13.2) |
| 4c | Terrain model, one ground for everything, terrain shadows | **Built** (§13.3–13.4) |
| 4d | Stairs, elevation microsite scoring, override zones, optimizer on terrain | DEFERRED (§13.5) |
| 4e | Pictures of the garden: plant model library, picture studio, render lab (not yet run against real services) | **Partly built**: see `docs/genai-render-plan.md` |
| 5 | Polish: warnings panel, view modes, harvest calendar, export presets UI | DEFERRED (§14) |

---

## 3. Tech stack

- **Vite + React + TypeScript** (strict). `npm install`, then `npm run dev`. Node 20.19+ or 22.12+.
- **State:** Zustand (`src/store.ts`) + Immer `produce`. Undo/redo = snapshot history capped at 200.
- **2D rendering:** SVG for vector objects; a `<canvas>` underneath for the background image and the sun heatmap.
- **Geometry:** own code in `src/lib/geometry.ts`; `clipper-lib` for offsets, unions, differences, intersections (`src/lib/offset.ts`). Bezier curves are flattened to polylines (tolerance 0.05 m) for all geometry tests. (`clipper2-js` was rejected: wrong offsets.)
- **Sun position:** `suncalc` 2.x (degrees; azimuth clockwise from north).
- **Heavy compute:** Web Workers via `comlink` (`src/workers/`): sun analysis and optimizer.
- **Persistence:** IndexedDB (`idb-keyval`) autosave; `jszip` for `.plants` files.
- **Tests:** Vitest (`tests/`) and Playwright (`e2e/`).
- **UI:** Tailwind v4 (`@tailwindcss/vite`), Radix primitives (`radix-ui`) wrapped shadcn-style in `src/components/ui/`, Motion (`motion`), Lucide icons (`lucide-react`), Inter + JetBrains Mono bundled via `@fontsource-variable` (no font fetched from the web). Tokens in `src/styles.css`; older panel rules sit in a `legacy` CSS layer that utilities override.
- **3D:** `three` via `@react-three/fiber` (+ `@react-three/drei` for OrbitControls and fat lines). Model loaders (`FBXLoader`, `GLTFLoader`) are imported on demand. The sun analysis needs no renderer.

---

## 4. Units, coordinates, orientation

- **Storage:** meters and degrees. Plan frame: **X = screen right, Y = screen up**, elevation **Z up**.
- **Display:** imperial only (`12' 6"`). Inputs accept `12'6"`, `12' 6"`, `12.5ft`, `12.5` (feet), `6"`, `6in`. Rule messages show feet to two decimals so near misses read correctly ("2.98 ft; needs 3.00 ft").
- **Origin / datum:** plan origin is the world origin; an optional datum point gives datum-relative coordinates in panels and export.
- **North:** `northAngleDeg` = clockwise rotation of true north from plan +Y. Affects sun math only. Set via the draggable compass or Settings.
- **View rotation:** a display-only rotation of the whole plan (View tab). Stored in the browser, never in the project; compass, labels and icons stay upright; arrows, box-select and Shift-constrain follow the screen.
- **Snapping:** placements (pen points, dragged points, trees, drops, datum, optimizer results) snap to a **2 in grid** when "Snap placements to grid" is on (`snapStepM`, default 2 in); shapes move by whole steps. Snap to existing points is separate. The display grid is 1 ft minor / 5 ft major.
- **Ground:** one project setting (`settings.groundSource`: flat / imported scan / terrain model, §13.4) gives the height of everything in 2D, 3D and the sun analysis.

---

## 5. Data model (`src/types.ts`, schema version 5)

```ts
type Id = string; type Vec2 = { x: number; y: number }; type HexColor = string;
interface Anchor { p: Vec2; in?: Vec2; out?: Vec2; smooth: boolean; z?: number }   // handles are absolute; z: §13.3, §13.4
interface PenPath { anchors: Anchor[]; closed: boolean }
interface Style { strokeColor?; strokeOpacity?; fillColor?; fillOpacity? }   // per-object overrides
interface BaseObject {
  id; label; locked: boolean; includeInOptimizer: boolean; style: Style; hidden: boolean;
  opacity?: number;      // 0–1, whole object, 2D and 3D (display only)
  hidden3d?: boolean;    // not drawn in 3D
  castShadow?: boolean;  // default true; structures, trees, vines: 3D and sun analysis
}

interface ZoneOptimizerPrefs {
  weights: { sun; winter; water; pollination; microsite; room };       // 0–10 each
  shrinkToFit: boolean;
  fillGaps?: boolean; fillMinWidthM?: number; fillMaxSizeM?: number; fillClearanceM?: number;
  counts?: Record<string, number>;                                     // unused since v3; kept for old files
}
interface PlantingZone extends BaseObject { kind: 'zone'; path: PenPath; optimizer: ZoneOptimizerPrefs;
  conformToModel?: boolean; ignoreSpacing?: boolean (zones only: no spacing rules inside) }   // default off: straight lines between the points (§13.4); on: follows the ground
interface Structure extends BaseObject { kind: 'structure'; path; heightM; inScan: boolean; clearanceOverrideM?; baseElevationM? }
type AreaType = 'hardscape' | 'lawn' | 'bed' | 'flowerBed' | 'vegGarden' | 'groundcover';
interface Area extends BaseObject { kind: 'area'; areaType; path; sunRequirement?: 'full'|'part'|'shade'; generatedBy?: Id }
interface WalkPath extends BaseObject { kind: 'path'; path; widthM; pathStyle: 'dirt'|'gravel'|'flagstone'|'stairs' }
interface Trellis extends BaseObject {
  kind: 'trellis'; path; species: 'grape'; vineSpacingM; heightM; foliageHalfWidthM;
  gapOverrideM?: number;          // tree clearance override
  allowRotation: boolean;         // optimizer may rotate it
  elevationOffsetM?: number;      // the row follows the ground; this raises/lowers all of it
  vineOverrides: Record<number, { label?; color? }>;
}
interface Plant extends BaseObject {
  kind: 'plant'; speciesId; pos: Vec2; elevationOverrideM?;
  targetCanopyDiameterM; heightLinked: boolean; heightOverrideM?; gapOverrideM?;
  prunedToFit?: { originalDiameterM: number };
  ignoreRules?: boolean;          // existing foliage (§9.4)
}
interface Settings {
  location: { label; lat; lon }; climate: ClimateData; northAngleDeg;
  globalGapM; trellisGapM; vineEdgeClearanceM?; structureClearanceM; overhangM; trunkSetbackM;
  gridSpacingM; groundSource: 'flat'|'scan'|'terrain'; snapToGrid; snapToPoints; snapStepM?;
  sun: { preset: 'annual'|'growingSeason'|'winterSolstice'|'summerSolstice'|'custom'; customRange?; gridResolutionM };
}
interface SiteModel {                           // imported scan (§13.2); the file itself stays in the browser
  fileName; sizeBytes; unitsScale; scale; rotationDeg; offset: Vec2; elevationM;
  visible; opacity; castShadows; show2d;
}
interface TerrainFace extends BaseObject { kind: 'terrain'; path: PenPath }   // points carry z (§13.3)
interface Project {
  schemaVersion: 5; settings; datum?; zones: PlantingZone[];
  structures; areas; paths; trellises; plants; overrideZones; terrain: TerrainFace[]; background?; model?: SiteModel;
  mutedWarnings?: { speciesId; warningId }[];   // muted per species (§11.6)
  customSpecies?: Species[];                    // user-defined plants (§6.4)
}
```

**Meaning of `locked` / `includeInOptimizer`:**
- Trees and vine rows: only **Locked** is shown; locked = the optimizer leaves it (the user can still move it). `includeInOptimizer` is always true for them.
- Areas and paths: `includeInOptimizer` = "No trunks here" (the optimizer won't put a trunk there).
- Zones and structures: neither applies (the optimizer never moves them).

**Migrations** (`src/lib/persistence.ts`, applied to opened files *and* restored autosaves):
- v1 → v2: the single `boundary` became the first planting zone.
- v2 → v3: trees/vines with `includeInOptimizer: false` became locked; weight `spread` → `room`.
- v3 → v4: optional `model` (imported scan); nothing to convert.
- v4 → v5: `settings.groundSource` = `'scan'` if the model had "trees on its ground" on, else `'flat'`; that model flag is dropped; `model.show2d = true`; `terrain: []`.

---

## 6. Species data

### 6.1 Fields (`Species` in `src/types.ts`)
Every built-in value has a `sources` entry, or is listed in `estimates`. Fields: `id`, `displayName` (common name shown in the UI), `commonName`, `variety`, `color`, `icon`, `matureHeightM [min,max]`, `matureSpreadM [min,max]`, `minMaintainableSpreadM`, `defaultTargetSpreadM`, `trunkHeightM` (2 ft for trees and grapes; roses ~4 in, they are shrubs), `chillHoursRequired`, `chillNote?`, `minTempToleranceC`, `frostTender`, `warmthPreference`, `sunRequirement`, `minSunHoursPerDay`, `idealSunHoursPerDay`, `waterNeed`, `deciduous`, `leafOffMonths`, `shadeDensityLeafOn/Off`, `pollination {selfFertile, avocadoFloweringType?, partnerBenefit, partnerRule?, maxPartnerDistanceM?}`, `harvestWindows`, `estimates`, `sources`. Grape only: `trellisOnly`, `vineSpacingM {default, recommendedRange}`, `trellisHeightM`, `foliageHalfWidthM`.

### 6.2 Built-in list (`src/data/species.json`; reasoning in `docs/plant-research.md`)

| id | Shown as | Color | Notes |
|---|---|---|---|
| `reed_avocado` | Reed Avocado | `#2F5D3A` | Evergreen, flowering type A |
| `fuerte_avocado` | Fuerte Avocado | `#6DBE45` | Evergreen, type B (partner for Reed) |
| `cheena_jackfruit` | Cheena Jackfruit | `#B5C934` | Evergreen, frost tender |
| `garden_rose` | Rose | `#C2185B` | Shrub: 4 in crown instead of the 2 ft trunk (the 2 ft rule is for trees and grapes), full sun 6+ h, medium water, no chill, pruned in January |
| `black_mulberry` | Everbearing Mulberry | `#5B2A6E` | Deciduous. Numbers are still *M. nigra*; nursery "Everbearing" is usually *M. alba × rubra* — **owner to confirm cultivar** |
| `flora_gold_apricot` | Flora Gold Apricot | `#E0A030` | Deciduous, 400 chill h vs site ~154 |
| `cara_cara_orange` | Cara Cara Orange | `#FFB673` | Evergreen (semi-dwarf assumed) |
| `santa_teresa_lemon` | Santa Teresa Lemon | `#F2D43D` | Evergreen (semi-dwarf assumed) |
| `white_madeira_fig` | White Madeira Fig | `#A9825A` | Deciduous; breba + main crop |
| `grape` | Grape | `#5E6BC4` | Trellis only |

Adding built-in species: fill every field from reputable sources (UC ANR, CRFG, extension sites, SoCal nurseries), San Diego timing, a source per field, `TODO` + `DECISIONS.md` entry if no source.

### 6.3 Canopy sizing
- Slider range `[minMaintainableSpreadM, max(matureSpreadM)]`, natural range shaded; typed values outside are allowed (size warning).
- **Height linked** (default): `trunk + spread × canopyHeightRatio` (1.05 `[DEFAULT]`, `lib/config.ts`): the canopy is about as tall as it is wide, in 2D shadows and in 3D. Not clamped to the natural height range.
- 3D canopy: ellipsoid, horizontal radius = spread/2, vertical semi-axis = (height − trunk)/2, centered at trunk + semi-axis.

### 6.4 User-defined plants
"+ New plant…" in the palette opens a form: name, color, typical / smallest / largest canopy width, height range, canopy shade %, min and ideal sun hours, water need, chill hours (optional), cold-damage °F, frost tender, warm/neutral/cool preference, evergreen or deciduous with leaf-off months. Stored in `Project.customSpecies` (ids `custom_…`), registered into the species lists at runtime (`syncCustomSpecies` in `src/data/index.ts`). Generic fruit icon in the plant's color. Self-fertile, no harvest windows. Editable; deletable when no tree uses it.

---

## 7. 2D visual design

### 7.1 General
White background; light gray grid (1 ft minor hidden when zoomed out, 5 ft major); scale bar bottom-left; compass top-right. System UI font; no gradients. Every object's stroke/fill color and opacity can be overridden in Properties.

### 7.2 Trees
- Circle at canopy diameter, stroke 80% / fill 30% in species color.
- Multi-colored fruit icon at center (hand-authored SVGs in `src/assets/icons/`), 12–48 px on screen; trunk dot under it.
- Below the circle: label (tree's name, default = common name, no number) and canopy size ("12' canopy"), toggled by View → Labels.
- **Status icon stack** at the upper right (screen space), top to bottom: sun (green ≥ ideal hours, amber between minimum and ideal, red with ring < minimum, gray not computed), one amber icon per warning type (chill, frost, pollination, water, size), pruned-to-fit (scissors), locked. Hover for details.
- **Existing foliage** (`ignoreRules`): always black, dashed outline, plain foliage icon, no status icons.
- **While the heatmap is shown:** tree circles and vine foliage turn gray; icons keep their colors.

### 7.3 Rule-violation state
Red (`#E03131`) dashed outline that slowly rotates (~1 rev / 4 s; static with `prefers-reduced-motion`), no flashing. Trees: around the canopy. Vine rows: around the whole foliage band. Horticultural warnings never use red.

### 7.4 Other objects
| Object | Look |
|---|---|
| Planting zone | black 2 px outline, label at its top; dashed gray overhang envelope around the merged zones |
| Structure | slate `#3B4A5A` outline, fill tint over an opaque white backing (doesn't show the photo through), label at center |
| Areas | solid fills: hardscape `#C9CCD1`, lawn `#BFE3A8`, planting bed `#DCE5C3`, flower bed `#F4C6DD`, vegetable garden `#E6D5B3`, groundcover `#CDE8D6`; type icon + "W × L · N sq ft" (smallest enclosing rectangle) at the roomiest point when there's room on screen |
| Paths | ribbon of `widthM`: dirt (tan), gravel (speckle), flagstone (stones), stairs (14" treads) |
| Vine row (trellis) | brown wire, posts ≤ 20 ft apart and at ends, blue-violet foliage band (2 × half-width), grape icon per vine, label "Grape Vine" + "7 vines · 42' 0"" below; selected = blue band outline |

---

## 8. Tools & interaction

**Number boxes** (lengths and plain numbers, everywhere, including blank override boxes, which start from the value in effect): press and drag left/right inside the box to adjust (2 px per step; lengths ½ in per step by default, site model position 1 in; Shift ×10, Alt ×0.1). A press without movement focuses the box with its text selected for typing. A drag is one undo step and the sun heatmap waits until release. The site model's rotation also has a slider.


### 8.1 Layout (v2.5, see DESIGN.md §4)
- **Top bar (48 px):** Project menu (name ▾: New, Open, Save, Save as, Export for 3D apps, Background photo, Restore a backup, Settings, Theme light/dark/match computer) · **2D | 3D** (Tab or ` switches) · **Export**.
- **The plan or 3D view fills the rest; everything else floats over it.** Left: tool rail (Select, Garden area, Building, Lawn & beds, Path, Grape row, Ground shape, Measure, Plants). Plants opens the **plant tray** (search, cards with icon, name, canopy; "Add your own plant"); pressing a tree closes the tray and starts placing it.
- **Bottom toolbar:** Undo, Redo · lenses **Sun** and **Arrange** · **Layers** · zoom out/in, Show everything (F). A lens button opens its panel on the right; pressing it again closes it.
- **Right panel (dock):** Details for the selection (opens on selection, closes on deselect; pin keeps it open and shows "Your garden"; ✕ keeps it shut until Details is pressed), or Sun, Arrange or Layers.
- **Context bar** above the selection (top center in 3D): name, kind, status (Looks good / Needs attention), Keep in place, Duplicate, Delete, Details. Hidden while dragging, drawing or placing a tree.
- **Right-click menu** on the plan (long-press on touch; selects what is under the pointer first): Details, Duplicate, Keep in place, Already planted, Hide in 3D, Delete; on empty ground Add a tree, Check the sun, Show everything, Settings.
- **Hint pill** (top center) for the active tool: what to do, plus lawn/bed kind and path style/width; background alignment prompts. Nothing while just selecting.
- **Top left:** "n of 5 basics" progress chip in 2D (opens Your garden); in 3D the ground choice **Site scan | Ground shapes** (was "3D Scan | 3D Terrain").
- Under 768 px wide: the tool rail becomes a row above the bottom toolbar and the right panel a bottom sheet.
- **Details:** the selection: kind, name (editable), Duplicate, Delete, a status line ("Looks good" / Needs attention / Heads up), the essentials, then folded sections (Height, Position, Spacing, Look …; each remembers being opened). Nothing selected → **Getting started** (Show your yard → Draw where trees can grow → Add trees → Check the sun → Arrange; the next step has a button) and a garden summary.
- **Layers:** switches (grid, names, garden areas, background photo, site scan in Plan), the Ground everything stands on, **In your garden** (every object by kind; click selects, also hidden or see-through ones; the eye hides/shows it in 3D), then folded: Background photo, Site scan, 3D view, Turn the plan. A new selection opens Details, except a click in this list.
- **⚙ Settings** (dialog, Esc closes): spacing rules, drawing & snapping, reference point, muted warnings, location & climate.
- **Sun lens:** a "Sun map on the plan" switch at the top of the Sun panel (was the Sun map button in the top bar).
- **Look (Details → Look, every object):** See-through (2D and 3D), Hide in 3D, Casts shadow (buildings, trees, grape rows; off = no shadow in 3D or in the sun analysis, e.g. when the scan already casts it), colors.

### 8.2 Tools & shortcuts
| Tool | Key | Behavior |
|---|---|---|
| Select | V | Click selects, Shift-click adds, drag empty space to box-select (screen-aligned). Drag a *selected* thing to move it. A single selected shape shows round point handles (§8.3). |
| Garden area (planting zone) | Z (B) | Pen tool for closed zones; any number. |
| Building (structure) | S | Pen tool, closed. |
| Lawn & beds (area) | P | Pen tool, closed; kind in the hint strip. |
| Path | L | Pen tool, open; style + width in the hint strip. |
| Grape row (trellis) | T | Pen tool, open; vines placed automatically. |
| Ground shape (terrain face) | G | Pen tool, closed; points carry heights (§13.3). |
| Reference point (datum) | D | Settings → Place reference point; click to place. |
| Measure | M | Click-drag (display only). |
| Pan | Space-drag, middle mouse, **arrow keys when nothing is selected** (Shift = bigger steps) | |
| Zoom | Wheel (toward cursor), Ctrl +/−, F = fit | |

Other keys: Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y, Ctrl+S / Ctrl+Shift+S, Delete, Esc, Enter (finish shape), arrows nudge a selection 0.5 ft (Shift 5 ft) along the screen axes.

### 8.3 Pen tool and point editing
- Click = corner; click-drag = smooth anchor with mirrored handles; Alt-drag a handle breaks symmetry; Shift = 15° steps (screen-relative).
- Close by clicking the first anchor or Enter; double-click or Enter finishes open paths; Esc cancels; Backspace removes the last draft point.
- **Select, then move — the same in Plan and 3D:** pressing an unselected thing only selects it (Shift toggles it in the selection); dragging a selected thing moves the whole selection; a selected shape's round point handles drag its points. An unselected thing never moves, so panning and orbiting can't move things by accident. (The separate Edit points tool was removed: Select does it.)
- **Editing a selected shape:** drag a point; double-click an edge, at least ~12 px from existing points, to insert a point (curves stay intact); Delete removes the selected point; double-click a point toggles corner/smooth. Tangent handles show only for the selected point.
- Numeric edit in Properties: selected point's X/Y (relative to the datum if set) and the length of the edge to the next point.

### 8.4 Plant interaction
- Drag from palette: ghost tree with live violation state and measurement guides; drop lands on the snap grid.
- Drag (once selected) with live violations and guides to the 2–3 nearest constraints (`4' 2" / need 8' 0"`).
- **Shift on release:** nearest spot (spiral search ≤ 20 ft) that satisfies all hard rules, preferring a nearby grid point.
- **Alt-drag duplicates** the selection: trees, structures, vine rows, areas, paths, zones (copies get new ids; trees are unlocked).
- Multi-select: move, delete, lock/unlock, change species.
- Canopy: slider + typed input, or drag the round handle on the canopy edge of a **selected** tree (live readout "12' canopy · was 10'", 1 in steps, one undo step); height linked/unlinked; per-tree gap override; base elevation.

### 8.5 Vine rows (trellis)
- Vine count = `floor(length / spacing)` (min 1, +1% tolerance), **spread evenly over the whole length**; Properties shows the tally and the actual spacing when it differs.
- Recommended spacing 4–9 ft shown next to the input (species.json; UC: 4–8 ft) **[VERIFY range]**.
- New vine rows are named "Grape Vine" and start **locked**. Unlock to let the optimizer move it; "Optimizer may rotate it" appears when unlocked (straight rows: 45° headings; curved: any angle).

### 8.6 Background image
Import PNG/JPG (View tab or File menu). Big photos are shrunk to ≤ 4096 px WebP on import and on Save (the photo is only a tracing reference; the scale is adjusted so it stays put), which takes a 100 MB save down to a few MB. Two-point alignment: click two image points, then where they belong on the plan, or type the real distance between them (scale only). Opacity, show/hide, lock (unlocked = drag empty space to move it), replace, remove.

---

## 9. Rules engine (hard rules) — `src/lib/rules.ts`

Evaluated on every change (full pass; fast at this scale). All distances are plan distances. Rules pass within **1.5 in** of the requirement (`ruleToleranceM` in `src/lib/config.ts`). Zones are merged into one outline (`zoneArea`; a single zone is used as drawn); edges shared by touching zones are not treated as edges.

Let `r` = canopy radius, `gap(a,b) = max(gapOverride(a) ?? globalGap, gapOverride(b) ?? globalGap)`.

### 9.1 Trees
| Rule | OK when |
|---|---|
| Canopy gap | every other plant: `dist − r_a − r_b ≥ gap(a,b)` |
| Vine clearance | every vine row: canopy edge to foliage edge (exact distance to the possibly curved wire, minus half-width) `≥ trellis.gapOverride ?? trellisGapM` (8 ft) |
| Structure clearance | `dist(center, structure) − r ≥ clearanceOverride ?? structureClearance` (10 ft); trunk inside = violation |
| Trunk inside | trunk inside some planting zone |
| Trunk setback | trunk to merged zone outline `≥ trunkSetback` (3 ft) |
| Overhang | canopy may cross the outline by at most `overhang` (3 ft) |

### 9.2 Vine rows
| Rule | OK when |
|---|---|
| Zone edge | the **wire** (posts, vine trunks, the spline) stays `≥ vineEdgeClearance` (3 ft) inside the merged zone outline along the whole row; foliage doesn't count (any part of the wire outside = violation) |
| Structures | foliage edge to every structure `≥` that structure's clearance (10 ft) |
| Other rows | foliage bands don't overlap |
| Trees | see 9.1 (flagged on the tree) |

### 9.3 Output
Per object: `{ruleId, severity: 'error', message, otherObjectId?, actual, required}`. Errors drive the red state.

### 9.4 Existing foliage (`ignoreRules`)
A plant already on site. It may sit anywhere (also outside every zone), is never flagged, gets no warnings, is never moved by the optimizer (even if unlocked; turning it on also locks it), and is drawn black. Everything else still keeps its distance: trees use the normal canopy gap (flagged on the tree), vine rows their tree clearance (flagged on the vine row), the optimizer, room-left and gap fill treat it as an obstacle, and it still casts shade. It is ignored for neighbours' mixed-water warnings but counts as a pollination partner.

---

## 10. Site & climate data

- `src/data/site.json`: geocoded home location and a 10-year climate summary (~154 chill h below 45 °F, range 73–314; Utah ~327; avg Dec–Feb low 47.2 °F; record low 33.4 °F; USDA 10b; Sunset 24). Used as-is.
- Address only in `scripts/site.config.json` (git-ignored). `npm run fetch-site` (`scripts/fetch-site-climate.ts`) re-geocodes (US Census) and recomputes from Open-Meteo hourly history. **Not yet run successfully** (no network in the build environment); Sunset zone is kept from the previous file.
- All climate values are editable in Settings with the note: "Grid weather data (~1–10 km) captures coastal vs inland but not yard-level cold pockets."

---

## 11. Sun analysis — `src/lib/sun/`

### 11.1 Primitives
Tree = trunk cylinder (r 0.15 m, 2 ft) + canopy ellipsoid; canopy transmits `1 − density`, leaf-off density during `leafOffMonths` for deciduous species. Vine row = foliage box per segment (1 ft to `heightM`), grape density. Structure = opaque prism of `heightM`. Areas and paths cast no shadow. Analytic ray tests.

### 11.2 Sampling
Sun position from lat/lon/date (local time), rotated by `northAngleDeg`. Presets: **Annual average (default)**, growing season (Mar–Oct), winter solstice, summer solstice, custom range. Every 7 days (one day for solstices), every 15 min while altitude > 2°. Clear skies.

### 11.3 Heatmap
- Grid over the zones' bounding box at 1 ft (0.5 / 1 / 2 ft); runs in a worker 500 ms after edits settle (not during drags); stale jobs cancelled; progress shown.
- **Default: sun on the ground everywhere** (z = 0.05 m above the ground), so a tree shows its own shade under it. **Canopies are shown too (v2.7, the old "Under trees show" switch is gone):** in Plan each tree's circle is filled with the canopy value (the surface directly above each cell, ignoring that tree's own shade but including everything else; overlapping canopies: the relatively nearest tree owns the cell) drawn over the ground map; in 3D every facet of the canopy ellipsoid gets its own heat color (`canopyHours`: average direct-sun hours on 96 sample directions over the ellipsoid, counted only while the sun is on that side of the canopy, with terrain and other canopies shading it). Both appear only while the Sun Map is on. Both grids come from one run (`grid` = canopy view, `groundGrid` = ground view, `canopyMask`). Bed sun hours and gap-fill bed classes always use the ground. **Scanned trees:** scan surface inside a modelled plant's canopy (footprint x1.2, height band) is ignored as terrain, so the tree is not shaded twice.
- Perceptually uniform ramp (dark blue-purple → yellow), adjustable opacity, legend in h/day.

### 11.4 Sun tab
Analysis period, grid resolution, heatmap on/off + opacity, "Shadows at a moment" (date + time slider; projected silhouettes) and a results table (each tree's canopy sun hours vs need; each planted area's hours). Clicking a row selects the object.

### 11.5 Per-object metrics
Tree = mean over 5 upper-canopy points excluding itself. Planted areas = mean ground value inside the area (also under canopies). Winter-solstice shading of structures/plants by plants (optimizer).

### 11.6 Horticultural warnings (amber, never red)
Insufficient sun; chill hours (shows mean and range); frost / cold vs record low (frost-tender within 3 °F); pollination partner missing within range (avocado A ↔ B); mixed water needs (low vs high within gap + 10 ft); canopy outside the natural/maintainable range; bed sun vs its requirement (full ≥ 6 h, part 3–6 h, shade < 3 h). **Chill and frost warnings can be muted per species** ("Mute for all …" in a tree's Properties); muted ones are listed with Unmute under Settings → Muted warnings.

---

## 12. Optimizer — `src/lib/optimizer/`, `src/lib/capacity.ts`, `src/components/OptimizerPanel.tsx`

### 12.1 Purpose
For one planting zone at a time, rearrange the **unlocked trees and vine rows already in the zone** (trunk / midpoint inside) to satisfy all hard rules, score well on the priorities, and **leave as much room as possible for more trees**. Species and count never change. Locked plants, existing foliage, other zones' plants, structures and locked vine rows are fixed obstacles. Produces 3–5 distinct layouts.

### 12.2 Priorities (per zone, 0–10, defaults)
Sun requirement met (8) · Avoid winter shading (5) · Similar water needs grouped (4) · Pollination partners in range (6) · Microsite temperature match (4) · **Leave room for more trees (7)** — the share of positions where one more 7 ft-canopy tree could still stand (rewards tucking trees against edges and each other).

### 12.3 Algorithm
1. Probe grid (1 ft) of positions where a 7 ft tree could stand given fixed obstacles.
2. Multi-start (6): seed vine rows then trees (largest first) by random sampling, then simulated annealing (moves, same-zone swaps, vine translate/rotate). Energy = hard shortfall × 1e6 − weighted score. Fast sun model during search (~2 days/month, hourly); finalists re-scored with the full model.
3. Shrink-to-fit (on by default): shrink violators 5% at a time down to `minMaintainableSpreadM`, re-anneal; then trees that still can't fit are **kept** at the best spot found and listed as *Too crowded* (they show as rule violations). **Arrange never removes a tree.**
4. Snap results to the 2 in grid (keeping only grid points that add no shortfall).
5. Keep the best 3–5 that differ meaningfully (mean displacement > 1.5 × gap); fill to 3 in small zones.
6. Worker with progress and Cancel; budget ~12–45 s.

### 12.4 Room left (`roomLeft`)
For the current design and each layout: **how many more 7 ft-canopy trees fit** (6 in grid of rule-valid positions, greedy packing from several corners) and **the longest new straight vine row** (0/45/90/135°, keeping every vine rule) with its vine count. Auto-filled beds don't count against either.

### 12.5 Panel (top to bottom)
Zone (selector if several) → summary ("Rearranges 6 trees and 1 vine row… 2 locked objects stay put" + current room left; always shown so nothing below shifts) → **Generate layouts** (confirmation states how many unlocked objects move and how many locked ones stay) → results: ◀ chips (Current, 1…n with score) ▶ and one card (score, room left, priority bars, pruned list with original → new size, didn't-fit list, Discard all / **Apply**) → "Fill gaps with planting beds" toggle → collapsed **Settings** (priorities, shrink-to-fit, bed min width / max size / clearance). Applying is one undo step; the canvas previews the selected layout.

### 12.6 Gap fill — `src/lib/fill.ts`
Per zone, on demand (works on the current design, each previewed layout and the applied layout). Free space = zone − (canopies, structures, vine foliage, paths, user areas, each grown by clearance 1 ft). Opening by half the minimum width (3 ft) removes slivers and rounds outlines. Rings around trees are split with a 1 ft gap (no holes). Beds longer than the maximum size (6 ft, any direction) are cut across their long side into equal-area pieces with 1 ft gaps; the minimum width wins when the two conflict. All beds are generic **Planting bed** areas marked `generatedBy`; "Refill now" or applying a layout replaces them; "Keep as my own" detaches one.

---

## 13. Phase 4 — 3D, import, terrain

### 13.1 3D viewer — `src/components/Scene3D.tsx`, `src/lib/scene3d.ts`

- **Modes:** top bar **2D | 3D Import | 3D Terrain** (also View tab → 3D view → Show). 3D Import shows the imported scan as the ground mesh, 3D Terrain the terrain faces (§13.3); either way objects stand on the project Ground (§13.4). Without that mesh the view shows flat ground with the grid and the background photo. The 3D view is an overlay on the 2D canvas, which stays mounted (keyboard shortcuts, undo, 2D zoom keep working). The app starts in 2D; the mode is not saved.
- **Camera:** orbit (drag), pan (right-drag), zoom (wheel), never below the horizon. It **keeps its place** between 2D and 3D and between the two 3D modes (`cam3d` in the store, not saved). The first time, it frames the plan's own objects, not the whole scan (the scan only when the plan is empty). Presets: Overview (south-west, 35° up), Top, From south; Fit (F) re-frames the plan. **Opening 3D starts on the selected object** (or the one just placed or drawn, once), keeping the last viewing direction. Any orbit, pan or zoom of yours **ends a camera move in progress**. A small **X / Y gizmo** (bottom right, Plan and 3D) shows the plan's axes as they point on screen. **Fly to selection** (HUD link, View tab, or double-click an object) keeps the viewing direction and moves closer; moves are animated.
- **What is drawn (plan frame mapped to three.js Y-up like the Web export):** areas draped on the ground (split into ≤ 0.75 m triangles when the ground isn't flat); paths as a ribbon following their height profile (§13.4); zone outlines on the ground (Planting zones switch); structures extruded from their base elevation; vine rows as foliage boxes ≤ 0.5 m long standing on the ground, posts and a wire; trees as a trunk reaching 60 % of the canopy's vertical semi-axis into the faceted canopy ellipsoid (same dimensions as the shadow primitives). Existing foliage is dark gray; deciduous canopies and vines are see-through without shadow in leaf-off months. Objects' Opacity and Hide in 3D apply.
- **Look:** low-poly, flat shading, no outlines, no AO. **Color** uses the 2D fills; **Clay** a warm-gray palette. Imported scans: their own textures on a flat-shaded matte material that casts and receives shadows (the file's vertex colors and Phong settings are ignored); Clay mode = plain clay. The 3D Terrain mesh shows the background photo draped on it (Color mode), plain ground where the photo has no pixels.
- **Light:** hemisphere light + one shadow-casting sun at the **Sun tab's scrubber date and time** (whether or not 2D shadows are on); below the horizon = dim night light. The HUD shows mode, date, time and sun altitude.
- **Heatmap:** with the top bar's **Sun map** button on, the result is projected straight down onto whatever ground mesh is shown (scan, terrain or flat), so it reads on the mesh even when the analysis used another ground; areas and paths dim to 45 % like in 2D.
- **Labels:** canvas sprites; full size within 50 ft of the camera, shrinking to 40 % and fading out by 150 ft (`label3dFullM`, `label3dHideM`, `label3dMinScale`).
- **Interaction (same as Plan, §8.3):** click selects (Shift adds), empty space clears (orbit drags never change the selection). A **selected** object drags along a level plane through the point grabbed (trees on the snap grid, shapes by whole snap steps; the whole selection moves; one undo step; heatmap waits). Ground shapes don't drag as a whole in 3D (they are the surface you orbit over); they reshape by their points. A selected shape shows **round point handles** at its points: drag one to move the point across the ground (welded ground-shape points move together). The point gizmo (arrows) shows only on the **selected point** (the last one clicked); the other points are plain round handles. It has four flat **arrows** along the plan X (red) and Y (green) axes: drag one to nudge the point along that axis only (1 cm steps, 1 mm with Shift). Path, zone and area points (zones/areas not following the scan) also have a **vertical arrow** to raise or lower the point (1 cm steps). Dragging the point's centre still snaps to the face under the pointer. Layout previews don't drag.

### 13.1.1 Plant models and Create a Picture — `src/components/SplatPlants.tsx`, `PictureTaker.tsx`, `src/lib/render/`

- **Plant library:** `public/splats/library.json` lists one splat model (`.ply`, same folder) per species with its measurements (which way is up, ground level, trunk position, height, canopy width). Models are added with `npm run splat:add` (`scripts/splat/README.md`), which cleans junk blobs and measures the file. Rule-drawn stand-ins exist for every built-in species (`npm run splat:placeholders`); a real model always replaces its species' stand-in. The library is not part of the `.plants` file.
- **Plant models (Layers → 3D view, off by default):** every tree whose species has a model is drawn as that model: trunk on the tree's position, foot on the ground (§13.4), scaled uniformly so the canopy is exactly the tree's canopy width (the model keeps its own proportions, so its height can differ from the plan's height), turned by a fixed angle derived from the tree's id (the same in every session). The tree's simple shape stays in place, invisible (faint when selected), so selecting, dragging and shadows are unchanged. Grape rows keep their simple shapes. Off while the Sun Map is shown. The splat renderer (`@sparkjsdev/spark`) loads only when the switch is turned on.
- **Create a Picture (button, top right of the 3D view):** View = From above | Orbit (8 pictures) | This view; Light = As shown now | Morning (1 h after sunrise) | Midday (solar noon) | Evening (1 h before sunset) | All three, on the Sun tab's date; Shape = Landscape (3:2) | Portrait (2:3) | Square. It photographs the 3D view itself (names, grid, garden-area outlines and the selection hidden; camera, time and switches restored afterwards) and saves one PNG, or a zip when there are several. No render service is involved; pictures are at most 1536 px on the long side and never larger than the on-screen view.
- **Picture studio (3D view → Pictures; opens after Create a Picture):** pictures are kept in the browser (IndexedDB), each as layers: Plain (the 3D view as photographed), AI as returned, Final (AI plus repairs). Views of each layer, a Before / after slider against Plain, Save as PNG, Delete (press twice). **Make it a photo** sends the Plain layer to ComfyUI on this computer (`scripts/comfyui/README.md`; reached through the dev server at `/comfy`) for a light redraw: Model, Strength, optional Structure lock (ControlNet on the picture's own outlines), Seed, editable words (pre-filled with the view, the light and the species in view; no sizes); more settings folded. **Repair a part:** drag a box, say what should be there; only that piece (enlarged to about 1024 px, with context) is redrawn at strength 0.65 or more and pasted back with a soft edge. **Adjust:** brightness, warmth, color, contrast on the shown picture, no render. Create a Picture no longer downloads files; it saves into the studio.
- **Library code not reachable from the UI yet** (`src/lib/render/README.md`): easy photo match (stand point + direction + 2 or more pins), picture layers with a raw / final / discarded switch, repair by region, per-object descriptions and reference photos with one fixed generic house, depth alignment for photos, and the original render-service pipeline.

### 13.2 Site model import — `src/lib/model.ts`, `src/components/ModelPanel.tsx`

- **Import** (View tab → Site model): `.fbx`, `.glb`, `.gltf`, parsed in the browser. Tested with `Assets/<house-scan>.fbx` (258 MB, 250k triangles, three 8K UDIM textures): ~2 s, ~370 MB heap. On import the scan's **height grid** (highest surface, ≤ 600 cells on the long side) and a **top-down image** (unlit, ≤ 4096 px) are made once; a first import sets Ground to the scan if it was flat.
- **Storage:** the project stores file name, size and placement (`SiteModel`); the file itself stays in this browser's IndexedDB (one slot), not in `.plants`. A project whose file isn't in the browser shows "import it again".
- **Placement:** `plan = offset + R(rotationDeg) · (unitsScale × scale) · model_xy`, `z = elevationM + scale · model_z`. Units (m / cm / mm / ft / in; FBX unit scale isn't applied by the loader), scale ×, rotation (slider + box), move left↔right / down↔up / raise-lower (1 in per drag step). **Match background image** lays the model's footprint exactly over the ortho photo (top-left pixel = model (minX, maxY), width = model width; > 2 % proportion mismatch asks first).
- **Display:** Show in 3D, Show in 2D (a colorized, unlit top-down image under the 2D plan, default on: the scan's textures with no lighting; if that comes out nearly black it is re-rendered colored by height), Opacity (both), Casts shadows (3D).

### 13.3 Terrain model — `src/lib/terrain.ts`, Terrain face tool (G)

A very simple 3D editor for ground shapes, for when the scan is out of date or too noisy for the sun analysis.
- **Terrain faces** are polygons drawn with the Terrain face tool like any shape; each point has a height (`Anchor.z`). New points take the height of a terrain point at the same spot, else of the terrain under them, else 0. Curved edges interpolate between points.
- **Welded points:** points of different faces at the same plan position (within 1 cm) move and change height together.
- **Heights:** Properties → point → Elevation (box, drag to adjust), or drag the point's round handle up/down in 3D Terrain.
- **Extrude edge** (Properties of a face, with a point selected): adds a face off the edge from that point to the next, pushed **Out** (default 10 ft) and **Down** (default 4 ft); the panel shows the resulting slope. The new face shares the edge. Each face shows its slope (least-squares plane).
- 2D: **hidden in Plan for now** (it drew black). Only the dashed outline (and point heights) of the selected face, or of every face while the Ground shape tool is on, so faces can still be edited; the shape is seen in 3D Terrain.

### 13.4 Ground and elevations — `src/lib/ground.ts`

- **Ground setting** (View tab and Sun tab → Ground): **Flat (0 ft)**, **Imported scan**, or **Terrain model**. Everything stands on it in 2D (elevation boxes), 3D and the sun analysis. It is a height grid: the scan's grid placed with the model placement, or the terrain faces rasterized (≤ 500 cells on the long side). Off the grid the ground is 0.
- **Trees:** base = elevation override, else the ground under the trunk. **Structures:** base = Base elevation, else the lowest ground on a ring 1 ft outside the footprint (inside it, a scan shows the roof). **Vine rows:** follow the ground along the row, plus Raise/lower. **Paths:** follow the ground; a point with its own Elevation pulls the path to that height, blending linearly to the neighbouring points (for scan noise). **Areas and zone outlines:** draped on the ground (3D).
- **Elevation boxes** with a blank value (tree base, structure base, path point) show the ground value as placeholder and drag-adjust straight from it.
- **Sun analysis on the ground:** sample points stand on the ground; shadow casters stand where they are drawn; **hills block the sun**: each heatmap cell gets a horizon table (64 directions, out to 120 m, steps growing 5 %) from its sample height, and a sun direction below the horizon gives no direct sun there. Canopy sample points march the ground directly. Horizon rows are cached in the worker, so moving one tree recomputes only the cells it covers. With the scan as ground its roofs and trees are part of the horizon (turn off Casts shadow on structures that duplicate them).
- **Not on the ground yet:** the 2D instant shadow outlines (time scrubber) and the optimizer's sun scoring still assume flat ground; JSON export heights don't add the ground.

- **Garden areas don't follow the model by default (v2.5).** A garden area's points have heights (`Anchor.z` when snapped in 3D, else the ground under the point) and the area is a straight-edged surface through them, in 3D and as the sun analysis' sample height inside it, so a tree canopy or roof in the scan under it is not "ground". Garden area → Details → *Follow the 3D scan surface* turns the old draping back on. Trees, vine rows and other objects still stand on the project Ground.
- **Garden area size (2026-11-25):** Details shows read-only Width (bounds) and Height (bounds) along the plan's x/y axes (not the rotated view), Perimeter (feet-inches) and Area (sq ft) of the zone's own outline.
- **Ignore spacing (v2.7):** Garden area → *Ignore spacing rules* (`PlantingZone.ignoreSpacing`). A plant whose trunk is inside such a zone has no gap, setback, overhang or clearance checks, other plants don't measure against it, and a vine row whose midpoint is inside has no vine-edge, structure or overlap checks. Trunks must still be inside some zone.
- **3D point snapping near garden areas (v2.7):** a point drag over a garden area or lawn/bed skips scan faces more than 2 ft (`snapAboveAreaM`) above that area's surface (a scanned canopy or roof), so the point lands on the ground below.
- **Sun map extras (v2.6):** the 3D heat overlay only paints scan surfaces from 1 ft above to 4 ft below (`heatReachUpM`, `heatReachDownM`) the garden-area surface; a legend (hours of direct sun per colour) shows in Plan and 3D whenever the map is on; Plan draws a seasonal sun-path chart (Jun 21 / equinox / Dec 21 arcs, hour lines) when *Sun path in Plan* is on (default). Vine rows show a lock badge when locked; Shift+release on a vine row drops it at the nearest rule-safe shift (`findValidTrellisShift`). Lilac ('Lavender Lady', low-chill Descanso hybrid) added.
- **3D point dragging snaps to faces as the camera sees them** (scan or terrain mesh, a ray from the pointer; the first face hit, so a point can go under an eave) and stores that height on garden-area and path points. With no face under the pointer (flat ground) it moves on the level plane and the placement grid. Ground-shape points are not snapped to the mesh.

### 13.5 Still deferred (from v1.1)

- **Override zones:** `flatten` to an elevation; `excludeFromShadows`.
- **Stairs** from the heightfield: tally and steepness warnings. (Stairs paths already extrude into steps in 3D: ~6.5" risers, the step count follows the path's height change; a flat stair is one slab.)
- Elevation-based warm/cold microsite scoring in the optimizer.
- Renderer output of depth and flat-color ID masks for a future genAI render pass; AO; contour lines.

## 14. Phase 5 — Polish (DEFERRED)
- Warnings panel grouped by severity, click to select/zoom (per-species muting of chill/frost already exists).
- View modes recoloring objects: species, water need, sun need, **harvest window** (month scrubber; 12-month strip with producing-plant counts).
- Export presets UI.

---

## 15. Acceptance criteria (all currently met; covered by `npm test` and `npm run e2e`)

**Phase 1:** runs locally with no runtime network requests · draw/edit/numerically edit zones, structures, all area types, paths, vine rows · place all tree species, move, nudge, Alt-duplicate, multi-select, lock, delete · canopy slider bounds and height link · live rules with rotating red outline, guides, Shift-drop · even vine spacing and tally · style overrides, species colors and icons · background two-point alignment · north and datum · undo/redo · autosave (working + 2 rolling backups) and `.plants` save/open · JSON export (Unreal / Web) · no horticulture numbers hard-coded.

**Phase 2:** heatmap for all presets with legend; shadows from canopies (density, leaf-off), trunks, vine foliage, structures; north angle respected (structure shadow points north at solar noon); canopy cells show the tree's own sun with one-sided shade; time scrubber; per-tree and per-bed sun; amber warnings with muting.

**Phase 3:** confirmation before run; locked plants and existing foliage never move; species and counts unchanged; 3–5 layouts satisfying all hard rules (or reporting pruning / didn't fit); shrink-to-fit never below the minimum; priorities change results; "room" priority pushes trees to edges; room-left metrics; results on the 2 in grid; gap fill with min/max sizes; worker with progress and cancel.

**Phase 4 (3D, import, terrain):**
- *4a* — Dragging a selected tree in 3D moves it along the ground, the 3D view makes no requests outside this computer in the tested flow (no scan, plant models or picture studio), and 2D comes back unchanged. Select-then-move behaves the same in Plan and 3D (a press only selects; a drag moves the selected thing). Tests: `e2e/smoke.spec.ts` "3D view: toggle, drag a tree…" and "select then move, the same in Plan and 3D…"; camera, light, label fade and stair geometry in `tests/scene3d.test.ts`.
- *4b* — Matching the background lays the scan's footprint exactly over the photo, respects rotation and units, and reports a proportion mismatch. Tests: `tests/model.test.ts`. Importing a real scan and its look in the browser: manual (the 258 MB test scan isn't loaded in tests).
- *4c* — A terrain face drawn flat has height 0, an extruded edge with Down = Out × tan 23° slopes 23°, welded points rise together, and trees, buildings, paths and vine rows stand on that ground; a hill to the south shades the yard below it. Tests: `tests/terrain.test.ts`, `tests/ground.test.ts`, and `e2e/smoke.spec.ts` "terrain tool: draw a face, extrude an edge 23°…".
- *4a–4c visuals* (terrain shadows and the heat overlay on the 3D mesh, how the scan and photo drape look): manual.

---

## 16. JSON export — `src/lib/export.ts`

File → Export JSON. Presets: **Unreal** (Z-up, cm, left-handed: `(X,Y,Z) = (y, x, z) × 100`) and **Web/three.js** (Y-up, m, right-handed: `(X,Y,Z) = (x, z, −y)`). Include shapes (default on).

```json
{
  "meta": { "app": "Fully Grown", "schemaVersion": 1, "exported": "…", "preset": "unreal", "units": "cm",
            "upAxis": "Z", "handedness": "left", "northAngleDeg": 12.5, "datum": { "x": 0, "y": 0, "z": 0 } },
  "plants": [ { "id": "p_7f3a", "label": "Reed Avocado", "species": "reed_avocado", "color": "#2F5D3A",
                "position": {…}, "positionFromDatum": {…}, "canopyDiameter": 305, "height": 760, "trunkHeight": 61,
                "pruned": false, "originalCanopyDiameter": null, "locked": true, "existing": true } ],
  "vines":  [ { "id": "t_01_v3", "label": "Grape #3", "trellisId": "t_01", "species": "grape", "color": "#5E6BC4",
                "position": {…}, "positionFromDatum": {…} } ],
  "shapes": [ { "type": "plantingZone" | "structure" (height) | "area" (areaType) | "path" (style, width)
                | "trellis" (height, foliageWidth), "closed": …, "points": [ {x,y,z}, … ] } ]
}
```
`existing` appears only on existing-foliage plants. Curves are flattened; no 3D geometry is exported. (`meta.schemaVersion` is the export format version, separate from the project schema.)

---

## 17. Persistence — `src/lib/persistence.ts`

- `.plants` = zip of `project.json` + `background.(png|jpg)`.
- Autosave to IndexedDB 2 s after the last edit; every 5 min (if changed) rotate `working → backup1 → backup2`; also one rotation at the first save of a session. On startup, offer to restore. File → Restore backup… lists all three.
- Both opened files and restored autosaves go through `migrate()`.
- View rotation is kept in browser `localStorage`, not in the project.

---

## 18. Defaults (`src/lib/config.ts`, `src/lib/factory.ts`)

| Setting | Default |
|---|---|
| Location | home (site.json); fallback San Diego center |
| Canopy edge-to-edge gap | 8 ft (per-tree override) |
| Tree canopy to vine foliage | 8 ft (per-row override) |
| Vine foliage to zone edge | 3 ft |
| Canopy / vine foliage to structures | 10 ft (per-structure override) |
| Canopy overhang past zone edge | 3 ft |
| Trunk setback from zone edge | 3 ft (rule of thumb, not code) |
| Snap step | 2 in |
| Structure height | 15 ft |
| Trunk height | 2 ft |
| Path width | 3 ft |
| Vine row height / spacing / foliage half-width | 6 ft / 6 ft / 1.5 ft |
| Sun period / grid | Annual average / 1 ft |
| Optimizer priorities | sun 8, winter 5, water 4, pollination 6, microsite 4, room 7 |
| "Room left" probe tree | 7 ft canopy |
| Planting beds min width / max size / clearance | 3 ft / 6 ft / 1 ft |
| Tree stroke / fill opacity | 80% / 30% |
| Violation color | `#E03131` rotating dashed outline |

---

## 19. Open items for the owner
1. Mulberry: which cultivar? ("Everbearing" vs black mulberry numbers in species.json.)
2. Citrus rootstock (sizes assume semi-dwarf).
3. Review the `estimates` fields in species.json (min pruned sizes, water categories, shade densities, partner distance).
4. Default structure height for decks vs buildings (one default, 15 ft, editable per structure).
5. Run `npm run fetch-site` once with network access, or keep the provided site.json.
6. Vine zone-edge clearance is measured from the wire (confirmed 2026-11-13).
