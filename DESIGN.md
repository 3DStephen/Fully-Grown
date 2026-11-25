# DESIGN.md

> Read this before building or changing any UI. When a request conflicts with this file, ask before deviating.
> Consolidated 2026-11-25 from the new design brief, the earlier interface doc (`DESIGN_old.md`) and the owner's
> choices on the mockups (concept C "lenses and context bar" with concept A's floating toolbars and right-click menu).

## North star
**As easy as Airbnb, as deep as Miro and Asana.** A calm, neutral, precise interface where the user's garden is the loudest thing on screen. Depth is always available but never in the way.

**One-line aesthetic:** Stripe's restraint, plus Asana's tactility, wrapped around a Miro-style canvas.

---

## 1. Principles (in priority order)
1. **Content over chrome.** The plan or 3D scene gets the whole screen. UI floats over it and recedes until needed.
2. **One primary action per screen or state.** Everything else is secondary or hidden.
3. **Progressive disclosure.** Simple by default. Advanced controls appear only on selection, in Details, or in right-click menus.
4. **Never lose the user.** There is always a clear "where am I / how do I get back". Max 2 levels of nesting.
5. **Direct manipulation first, but never by accident.** Drag, reshape and resize on the canvas before reaching for a form field. Only a *selected* thing can be changed by dragging (§6).
6. **Feedback for every action.** Hover, press and success states always exist. Motion confirms; it doesn't decorate.
7. **When in doubt, remove.** Fewer options, fewer borders, fewer colors.

## 2. References / anti-references
| Borrow from | What |
|---|---|
| Stripe | Typography, neutral palette + single accent, precise spacing |
| Airbnb | Low visual noise, clear hierarchy, generous whitespace |
| Instagram | Flat top-level navigation (≤5 destinations) |
| Miro | Jump-in canvas, floating toolbars, playful-but-simple tools |
| Asana | Tactile micro-interactions, satisfying checkboxes, small celebrations |
| Duolingo | Hand-holding onboarding, visible progress |
| Wealthfront | Linear guided flows, impossible to get lost |

Avoid: Amazon/YouTube (competing content, many CTAs), legacy Fidelity (sprawl), Salesforce (deep menus), Unreal/Blender (many permanent zones), Fortnite (flashy overload).

## 3. Plain words (same word everywhere)
Gardeners shouldn't translate. The UI uses these names; code keeps the old type names.

| UI word | Code name |
|---|---|
| Garden area | zone (planting zone) |
| Building | structure |
| Lawn & beds | area |
| Path | path |
| Grape row | trellis |
| Ground shape | terrain face |
| Arrange | optimizer |
| Already planted | ignoreRules (existing foliage) |
| Keep in place | locked |
| Layers | objects + view options |
| Details | properties (the inspector) |
| Sun | sun analysis + heatmap |

Tree labels are the common name, no numbers ("Reed Avocado", "Grape Vine").

---

## 4. Workspace layout (desktop, ≥ 768 px)
```
┌──────────────────────────────────────────────────────────────────────────┐
│ 🌱 Hillside garden ▾              [ 2D | 3D ]                  ⇪ Export │  top bar, 48 px
├──────────────────────────────────────────────────────────────────────────┤
│ ▬▬▬▭▭ 2 of 5 basics      ( hint pill for the active tool )      ┌───────┐ │
│                                                                  │Details│ │
│ ┌─┐            ┌──────────────────────────────┐                  │  or   │ │
│ │➤│            │● Reed Avocado ✓ │📌 ⧉ 🗑 │ Details›│  context bar │ Sun / │ │
│ │⬠│            └──────────────────────────────┘                  │Arrange│ │
│ │⌂│                    ( selected tree )○  ← canopy edge handle  │Layers │ │
│ │▭│                                                              └───────┘ │
│ │⟿│                       CANVAS (plan or 3D)                              │
│ │▥│                                                                compass │
│ │⛰│          ┌──────────────────────────────────────────────┐   axes     │
│ │📏│          │ ↶ ↷ │ Lens: ☀ Sun ✦ Arrange │ ≋ Layers │ − + ⛶ │           │
│ │🌱│          └──────────────────────────────────────────────┘   scale    │
└──────────────────────────────────────────────────────────────────────────┘
```
- **Top bar (48 px): nothing else.** Left: the **Project menu** (name ▾): New, Open, Save, Save as, Export for 3D apps, Background photo, Restore a backup, Settings, Theme. Center: **2D | 3D**. Right: **Export** (the one primary button).
- **Tool rail (floating, left, vertically centered):** Select, Garden area, Building, Lawn & beds, Path, Grape row, Ground shape, Measure, then **Plants**. Icon-only with tooltips (name, what it does, shortcut).
- **Plant tray:** opens beside the rail from Plants. Search, every tree (icon, name, canopy), "Add your own plant". Pressing a tree closes the tray and starts placing it (drag onto the plan, or click the plan). The plant list is the heart of the app: one click away, never more.
- **Bottom toolbar (floating, centered):** Undo / Redo · **Lenses**: Sun, Arrange · Layers · Zoom out / in / Show everything.
- **Lenses** change what the scene shows and open their panel on the right: **Sun** (sun map, period, shadows at a moment, results), **Arrange** (layout suggestions; never removes a tree). Clicking an active lens turns it off.
- **Right panel (the dock, floating, 340 px):** shows **Details** for the selection, or the open lens, or **Layers**. Details opens on selection and closes on deselect; it can be **pinned** open (then shows "Your garden": the getting-started list and summary) or **closed** from its ✕ (stays shut until "Details" is pressed again). Sections inside are collapsible; advanced sections start collapsed and remember being opened.
- **Context bar:** floats just above the selection (below it if there is no room; top-center in 3D). Name + kind, a status pill (Looks good / Needs attention), Keep in place, Duplicate, Delete, Details. Hidden while dragging or drawing.
- **Right-click menu** (long-press on touch): the full action list for what is under the pointer, grouped, shortcuts on the right. On empty ground: Add a tree, Check the sun, Show everything, Settings.
- **Hint pill (top center):** one sentence on what the active tool does, plus its options (lawn/bed kind, path style and width). Hidden while just selecting. Background alignment uses the same spot.
- **Top-left:** onboarding progress chip in 2D; the 3D ground choice (**Site scan | Ground shapes**) in 3D.
- Compass and view rotation bottom-right, axis gizmo above it, scale bar bottom-left, sun legend bottom-left above the scale.
- Floating panels never cover more than ~25 % of the canvas width (dock 340 px of a 1440 px screen).

## 5. 2D / 3D
- One scene, two views: `[2D | 3D]` in the top bar. Shortcut: `Tab` or `` ` `` (when no text box has focus).
- **Selection, Details and undo history persist across modes.** Same tools where possible.
- What the 3D view stands on: **Site scan** or **Ground shapes**, chosen from the chip at the top-left of the 3D view (this replaces the old "3D Scan | 3D Terrain" buttons).
- 3D navigation: orbit / pan / zoom, axis gizmo, "fly to" and camera presets. The right-click menu is plan-only (right-drag pans in 3D).
- Switching should animate the camera (~400 ms) from top-down to perspective. *Not built yet:* the plan is SVG and 3D is three.js, so today the 3D view appears over the plan without a camera move.

## 6. Selecting, moving and resizing (identical in 2D and 3D)
- **Click selects. Drag a *selected* thing to move it.** An unselected thing never moves, so pans and orbits can't drag things by accident.
- Selected shapes show round point handles; drag a handle to move the point; double-click an edge to add one; in 3D a small arrow above a point raises or lowers it. Delete removes the selected point, else the selection.
- **Tree canopy:** a selected tree shows one round handle on its canopy edge. Only that handle resizes it (never the tree body), with a live readout ("12' canopy · was 10'"), snapped to the inch, one undo step. A tree's natural size still comes from the plant data; dragging only overrides it for that tree.
- Alt-drag duplicates. Shift on release snaps to the nearest spot that keeps every spacing rule.

## 7. Responsive and mobile
| Width | Layout |
|---|---|
| ≥ 768 | As §4 |
| < 768 | Tool rail becomes a scrolling row above the bottom toolbar; the dock becomes a bottom sheet (max 55 % height); toolbar labels drop to icons |

Rules: touch targets ≥ 44 px on phones, long-press = right-click menu, no hover-only functionality. *Not built yet:* sheet snap points (peek / half / full), pinch-zoom and two-finger pan on the plan, the 640 / 1024 split of the brief (one 768 breakpoint for now).

## 8. Onboarding
- A progress chip ("2 of 5 basics") sits top-left until the five basics are done (show your yard, draw a garden area, add trees, check the sun, arrange), then celebrates once and goes away. Clicking it pins "Your garden" open with the checklist; each step's button starts the right tool.
- Every empty state has one sentence of guidance + one primary action.
- *Not built yet:* opening a live demo garden on first run (with "Start my garden" always visible) and the 3–5 contextual tips. The demo will use `Projects/examples/example.plants`.

## 9. Motion and delight
| Use | Duration | Easing |
|---|---|---|
| Hover / press feedback | 100–150 ms | ease-out |
| Panels, popovers, menus, context bar | 150–250 ms | spring (stiffness 400, damping 30) |
| 2D↔3D camera | 400 ms | ease-in-out (planned) |
| Celebration | ≤ 800 ms | spring |

Buttons press to 0.97 and spring back. Celebrations are rare: basics complete (built); first project created, first export (planned). `prefers-reduced-motion` turns movement into near-instant changes.

## 10. Visual tokens (as built, `src/styles.css`)
**Tone:** neutral and precise. **Theme:** light by default; Dark and "Match computer" in the Project menu (kept in this browser only).

- **Neutrals:** zinc. App `#fafafa`, surfaces `#fff`, lines `#e4e4e7`, text `#18181b` / `#52525b` / `#71717a`. Dark: `#09090b` app, `#18181b` surfaces.
- **Accent: garden green `#2f7a4f`** (dark `#4fae78`). Used only for the primary button, selection and focus in UI chrome. Selection outline = accent 1.5 px with an 8 % fill.
- **Content keeps its own colors:** plant colors and icons, the sun heatmap ramp, rule warnings (red dashed outline, amber warnings) are part of the garden, not chrome, and are not restyled.
- **Type:** Inter (variable, bundled, no network). JetBrains Mono for numbers. Sizes 12 / 13 / 14 (body) / 16 / 20 / 24; weights 400 / 500, 600 for headings. Numbers use tabular figures.
- **Spacing:** 4 px grid (4, 8, 12, 16, 24, 32, 48, 64). **Radius:** 6 px controls, 10 px panels, 999 px pills. **Shadows:** `shadow-float` (toolbars) and `shadow-pop` (panels, menus, popovers) only.
- **Icons:** Lucide, 1.5 px stroke, 16 px in panels, 20 px in toolbars.
- Tokens are CSS variables on `:root` / `.dark`, exposed to Tailwind as `bg-surface`, `text-fg-2`, `bg-accent`, `rounded-ctl`, `rounded-panel`, `shadow-float`, `shadow-pop`, etc.
- *Known gap:* the plan canvas itself stays light in dark mode, and some panel internals still have light-only colors.

## 11. Components and stack
- **UI:** React 19 + **Tailwind v4** (`@tailwindcss/vite`) + **Radix** primitives (`radix-ui`) wrapped shadcn-style in `src/components/ui/`.
- **Motion:** `motion` (Motion for React). **3D:** react-three-fiber + drei. **Icons:** `lucide-react`.
- App components: `ui/Button.tsx` (`Btn`, `Tip`, `Segmented`, `Surface`, `Divider`), `ui/Menu.tsx` (dropdown + context menu items), `ui/theme.ts`, `ui/cn.ts`; `Toolbar.tsx` (tool rail, plant tray, hint pill), `CanvasToolbar.tsx` (bottom bar), `Dock.tsx` (right panel), `ContextBar.tsx`, `CanvasMenu.tsx`, `GettingStarted.tsx` (checklist + `BasicsChip`), `TopBar.tsx`.
- Shared selection actions live in `lib/actions.ts` (duplicate, delete, keep in place, hide in 3D) so Details, the context bar and the menu behave the same.
- **Panel internals** (Details sections, Sun, Arrange, Layers, Settings, dialogs) still use class rules, now in a `legacy` CSS layer that reads the same tokens. Tailwind utilities always win over them. Convert them to Tailwind/`ui` components when touched.
- New number inputs: `LenInput` / `NumInput` (drag-to-adjust). On/off: `Toggle`. Keep `data-testid`s stable.

## 12. Every screen must have
- [ ] Empty, loading, error and success states
- [ ] Hover, pressed, focus-visible and disabled states for every control
- [ ] Keyboard access + shortcuts for core tools (shown in tooltips and menus)
- [ ] Undo/redo for every canvas action
- [ ] Tooltips on all icon-only buttons (with shortcut)
- [ ] Mobile layout checked at 375 px
- [ ] Dark theme checked
- [ ] Reduced motion checked

## 13. Review loop (for Claude)
Before calling UI work done:
1. Screenshot desktop (1440), tablet (768) and phone (375) with Playwright, in 2D and 3D.
2. Critique against §1–3; list the top 5 issues by impact.
3. Fix, re-screenshot, repeat once.
4. Report anything that deviates from this file.

## 14. Decisions on the brief's open points (2026-11-25)
1. Stack: migrate everything to one stack (owner). Done for the shell; panel internals use the shared tokens through the legacy layer.
2. Top bar: Share/avatar dropped (local single-user app); Export is the primary action; file actions and Settings live in the Project menu; undo/redo moved to the bottom toolbar.
3. Sun and Arrange are lenses in the bottom toolbar; Layers sits beside them.
4. Plants: a tray from the tool rail.
5. Onboarding demo garden: planned, skippable, "Start my garden" always visible.
6. 2D↔3D camera animation: planned; today an instant switch.
7. Layers is toggled from the bottom toolbar, not the top bar.
8. "One accent" applies to UI chrome only (see §10).
9. 14 px body text; one 768 px breakpoint for now.
10. Plain words and select-then-move are kept (§3, §6).
11. Accent: keep the garden green (owner). Heatmap, warnings and plant icons unchanged (owner).
12. Direct manipulation: yes, but only on a selected thing; canopy resizes only from its edge handle (owner).
- Still open: command palette (not for v1), brand name ("Fully Grown" in docs, the app is still titled "Orchard Planner" in places).

## 15. Taste log
| Date | Project | Do more | Do less |
|---|---|---|---|
| 2026-11-25 | v1 setup | Calm canvas, tactile feedback | Permanent panels, extra options |
| 2026-11-25 | New shell | Actions next to the thing (context bar), lenses for whole-garden views | Docked tab strips, borders on every button |
