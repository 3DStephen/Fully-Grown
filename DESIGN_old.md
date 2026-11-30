# Interface design — from prototype to product (2026-11-12)

## What was wrong
The app grew by adding a panel, tab or checkbox for every feature. Seen as a whole:

- **Nine tools, five tabs, two menus, one option bar** — all visible at once, all equally loud. Nothing says what to do first.
- **Overlapping concepts.** "View" and "Objects" both decide what you see; "Settings" hid behind *deselecting everything*; the Ground setting lived in two tabs; "Edit points" duplicated what Select already did; 2D and 3D had different rules for selecting and dragging.
- **Engineer vocabulary.** Planting zone, structure, trellis, datum, overhang, setback, "ignore rules", "include in optimizer", "Optimizer". Correct, but a gardener has to translate every word.
- **Long flat property lists.** A tree showed ~20 controls with equal weight; the 3 things people change (kind, size, keep-in-place) were mixed with overrides almost nobody touches.
- **Prototype look.** System font at 13 px, gray hairlines, underlined links, unaligned controls, no icons, tiny hit targets (bad for touch and for older eyes).

## Principles
1. **One obvious next step.** An empty garden shows a short checklist (Draw your garden → Add trees → Check the sun → Arrange). Each step's button starts the right tool. Done steps tick themselves.
2. **Verbs on the left, details on the right.** Left = *Add* things (draw tools + the plant list, which stays as it is — it's the heart of the app). Right = *about the thing you selected*. Top = *how you look at it* (Plan / 3D) and the file.
3. **Plain words, same word everywhere.** Planting zone → **Garden area**. Structure → **Building**. Area → **Lawn & beds**. Trellis → **Grape row**. Terrain face → **Ground shape**. Optimizer → **Arrange**. Ignore rules → **Already planted**. Locked → **Keep in place**. Objects/View → **Layers**. Properties → **Details**.
4. **Most-used first, the rest folded.** Details open with the essentials and a status line ("Looks good" / what's wrong). Position, spacing overrides and appearance are folded sections that remember being opened.
5. **One way to select and move, in 2D and 3D.** Click selects. Drag a *selected* thing to move it. Selected shapes show round point handles; drag a handle to move the point; in 3D a small arrow above a point raises or lowers it. Delete removes the selected point, else the selection. An unselected thing never moves (no accidental drags while panning or orbiting).
6. **Big targets, calm visuals.** 15 px base text, 36–44 px buttons, icons with labels, one accent color (garden green), soft cards, no underlined links.
7. **Scales down to a phone.** Under 760 px the left rail becomes a bottom tool bar (Plants opens as a sheet), Details becomes a bottom sheet that can be collapsed, the top bar drops labels for icons.

## New layout
```
┌ Top bar ─────────────────────────────────────────────────────────────────────┐
│ 🌿 Orchard Planner · garden.plants     [ Plan | 3D Scan | 3D Terrain ]   ↶ ↷  ⚙  ☰ │
├ Add ──────────┬ Plan / 3D ─────────────────────────────────────┬ Details ──────┤
│ ➤ Select      │ hint: what this tool does / what to do next    │ Details Layers│
│ Draw          │                                                │ Sun  Arrange  │
│  ▱ Garden area│                                                │ ───────────── │
│  ⌂ Building   │                                                │ [selected     │
│  ▰ Lawn & beds│                                                │  thing, or    │
│  〰 Path       │                                                │  Getting      │
│  ╫ Grape row  │                                                │  started]     │
│  ◭ Ground     │                                                │               │
│  ↔ Measure    │                                                │               │
│ Trees         │                                                │               │
│  🥑 Reed …    │                                                │               │
└───────────────┴────────────────────────────────────────────────┴───────────────┘
```
- **Details**: the selection (name, status, essentials, folded extras, Duplicate / Delete). Nothing selected → *Getting started* + garden summary.
- **Layers**: what's drawn (switches: grid, labels, garden areas, background photo, scan), the Ground everything stands on, and the list of every object (click to select, even hidden ones; 3D eye per row). Background photo, site scan, 3D look and plan rotation are folded below.
- **Sun**: unchanged in substance (period, heatmap, moment-in-time shadows, results).
- **Arrange**: the optimizer, renamed; it never removes a tree.
- **⚙ Settings** (dialog): spacing rules, drawing/snapping, location & climate, muted warnings, reference point.
- **☰ Menu**: New, Open, Save, Save as, Export, Restore backup.

## Not done in this pass (next)
- Touch gestures for the plan (pinch zoom, two-finger pan) — the layout is ready for phones, the canvas still needs gesture handling.
- First-run sample garden and short animated hints.
- Undo history list, keyboard shortcut sheet.
- Icons are inline SVG/emoji-free glyph set kept simple; a real icon set (e.g. Lucide) would be the next polish step.
