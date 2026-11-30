# DESIGN.md

> Read this before building or changing any UI. When a request conflicts with this file, ask before deviating.

## North star
**As easy as Airbnb, as deep as Miro and Asana.** A calm, neutral, precise interface where the user's work is the loudest thing on screen. Depth is always available but never in the way.

**One-line aesthetic:** Stripe's restraint, plus Asana's tactility, wrapped around a Miro-style canvas.

---

## 1. Principles (in priority order)
1. **Content over chrome.** The canvas or scene gets the screen. UI recedes until it's needed.
2. **One primary action per screen or state.** Everything else is secondary or hidden.
3. **Progressive disclosure.** Simple by default. Advanced controls appear only on selection, in the inspector, or in right-click menus.
4. **Never lose the user.** There is always a clear "where am I / how do I get back." Use shallow hierarchy: max 2 levels of nesting.
5. **Direct manipulation first.** Drag, resize, and rotate on the canvas before reaching for a form field.
6. **Feedback for every action.** Hover, press, and success states always exist. Motion confirms; it doesn't decorate.
7. **When in doubt, remove.** Fewer options, fewer borders, fewer colors.

## 2. References (what specifically to borrow)
| Product | Borrow this |
|---|---|
| Stripe | Typography, neutral palette + single accent, precise spacing |
| Airbnb | Low visual noise, clear hierarchy, generous whitespace |
| Instagram | Flat top-level navigation (≤5 destinations) |
| Miro | Jump-in canvas, floating toolbar, playful-but-simple tools |
| Asana | Tactile micro-interactions, satisfying checkboxes, small celebrations |
| Duolingo | Hand-holding onboarding, visible progress |
| Wealthfront | Linear guided flows, impossible to get lost |

## 3. Anti-references (avoid)
- **Amazon / YouTube:** competing content, many CTAs, distracting side content.
- **Fidelity (legacy):** page sprawl, inconsistent patterns.
- **Salesforce:** deep nested menus and settings.
- **Unreal / Blender:** many permanent zones; users hunt for features.
- **Fortnite:** flashy visuals, information overload.

---

## 4. Workspace layout (desktop, ≥1024px)
**Hybrid model:** floating tools by default, docked panels on demand.

```
┌──────────────────────────────────────────┐
│ ◧ Project ▾     [2D | 3D]     Share  ◉   │  ← slim top bar (48px)
│ ┌─┐                              ┌─────┐ │
│ │✎│                              │Insp.│ │  ← inspector appears on selection
│ │▢│          CANVAS              │     │ │
│ │◯│                              └─────┘ │
│ └─┘                                      │  ← left tool rail (floating)
│          ┌───────────────────┐           │
│          │ ↶ ↷ │ tools │ zoom │           │  ← bottom floating toolbar
│          └───────────────────┘           │
└──────────────────────────────────────────┘
```
- **Top bar:** project name/switcher, 2D/3D toggle (centered), share, avatar. Nothing else.
- **Tool rail / toolbar:** floating, rounded, subtle shadow. Primary tools only; secondary tools in a `⋯` overflow.
- **Inspector:** opens on selection, closes on deselect. Can be pinned open. Sections are collapsible; advanced sections are collapsed by default.
- **Layers / outline panel:** hidden by default; toggled from the top bar or a shortcut.
- **Right-click menus:** the full action list for the current selection, grouped and separated. Show keyboard shortcuts on the right.
- Panels never cover more than ~25% of canvas width.

## 5. 2D / 3D
**Toggle between modes on the same scene.**
- Segmented control `[2D | 3D]` in the top bar. Shortcut: `Tab` or `` ` ``.
- Switching animates the camera (~400ms ease-in-out) from top-down to perspective. Never hard-cut.
- **Selection, inspector, and undo history persist across modes.**
- Same tools where possible; 3D-only tools (orbit, light, material) appear only in 3D mode.
- 3D navigation: orbit / pan / zoom with a small view cube in a corner. "Reset view" is always one click away.
- 3D viewport background (light theme): soft light-gray gradient with a subtle ground grid. No pure white, no pure black.

## 6. Responsive and mobile
**Full creation, simplified for touch.** Same capabilities as desktop, rearranged.

| Breakpoint | Layout |
|---|---|
| ≥1024 desktop | Hybrid layout above |
| 640–1023 tablet | Tool rail collapses into the bottom toolbar; inspector becomes a right drawer |
| <640 mobile | Canvas full-screen; bottom toolbar; inspector = bottom sheet |

Mobile rules:
- **Bottom sheet inspector** with 3 snap points (peek / half / full).
- **Long-press = right-click menu.**
- Gestures: 1-finger select/drag, 2-finger pan/zoom, (3D) 2-finger rotate to orbit.
- Touch targets ≥44px. Toolbar ≤5 visible tools + overflow.
- Top bar shrinks to: back, project name, 2D/3D toggle, `⋯`.
- No hover-only functionality anywhere.

## 7. Onboarding
**Start with a live demo project.**
- New users land in a pre-filled example project that shows off 2D, 3D, and the inspector.
- 3–5 contextual tips appear in sequence as the user acts (not a modal tour). Each tip is dismissible; "Skip tips" is always visible.
- A small progress indicator ("3 of 5 basics") lives in a corner until complete, then celebrates once and disappears.
- A clear **"Start a new project"** button is always visible from the demo.
- Every empty state has one sentence of guidance + one primary action.

## 8. Motion and delight
**Tactile, with small rewards.**
| Use | Duration | Easing |
|---|---|---|
| Hover / press feedback | 100–150ms | ease-out |
| Panels, popovers, sheets | 180–250ms | spring (stiffness ~400, damping ~30) |
| 2D↔3D camera transition | 400ms | ease-in-out |
| Celebration moments | ≤800ms | spring |

- Buttons and checkboxes have a subtle press scale (0.97) and spring back.
- Dragged objects lift slightly (shadow + 1.02 scale).
- **Celebrations are rare:** first project created, onboarding complete, first share/export. Never for routine actions.
- Respect `prefers-reduced-motion`: replace movement with opacity fades.

---

## 9. Visual tokens
**Tone:** neutral and precise. **Theme:** light by default, dark available.

### Color
- **Neutrals:** a single gray scale (e.g., zinc/slate), 50–950. UI chrome uses only neutrals.
- **Accent:** one brand color, used for the primary action, selection, and focus. Nothing else.
- **Semantic:** success (green), warning (amber), error (red), each used sparingly.
- Selection outline = accent, 1.5px, with an 8% accent fill on the selected area.
- Backgrounds: app `neutral-50`, surfaces `white`, borders `neutral-200`. Prefer spacing over borders to separate content.
- Dark theme: `neutral-950` app, `neutral-900` surfaces, same accent (lightened for contrast).
- Text contrast ≥ WCAG AA.

### Typography
- One sans family: **Inter** or **Geist**. Mono (Geist Mono / JetBrains Mono) for numeric inputs and code only.
- Scale (px): 12 / 13 / 14 (body, default UI) / 16 / 20 / 24 / 32. No more than 4 sizes on any screen.
- Weights: 400 and 500 for UI, 600 for headings. No bold body text.
- Numbers in the inspector use tabular figures.

### Spacing, shape, depth
- **4px base grid.** Allowed: 4, 8, 12, 16, 24, 32, 48, 64.
- **Radius:** 6px controls, 10px panels/cards, 999px pills. Consistent app-wide.
- **Shadows:** two levels only: `sm` for floating toolbars, `md` for popovers and menus. Soft, low-opacity.
- **Icons:** Lucide, 16px in UI / 20px in toolbars, 1.5px stroke, outlined. Filled only for the active state.

## 10. Components and stack
- **UI:** React + Tailwind + **shadcn/ui** (built on Radix) for accessible primitives.
- **Motion:** **Motion** (formerly Framer Motion).
- **3D:** **react-three-fiber** + **drei**.
- **Icons:** Lucide.
- Build a small set of app-specific components first: `FloatingToolbar`, `ToolRail`, `Inspector` (+ `InspectorSection`), `ContextMenu`, `BottomSheet`, `ModeToggle`, `ViewCube`, `EmptyState`, `Tip`.

## 11. Every screen must have
- [ ] Empty, loading (skeleton), error, and success states
- [ ] Hover, pressed, focus-visible, and disabled states for every control
- [ ] Keyboard access + shortcuts for core tools (shown in tooltips and context menus)
- [ ] Undo/redo for every canvas action
- [ ] Tooltips on all icon-only buttons (with shortcut)
- [ ] Mobile layout tested at 375px and touch gestures working
- [ ] Dark theme checked
- [ ] Reduced-motion checked

## 12. Review loop (for Claude)
Before calling UI work done:
1. Screenshot desktop (1440px), tablet (768px), and mobile (375px) with Playwright, in both 2D and 3D modes.
2. Critique the screenshots against Sections 1–3. List the top 5 issues ranked by impact.
3. Fix them, re-screenshot, and repeat once.
4. Report anything that required deviating from this file.

---

## 13. Open questions (decide later)
- Command palette (⌘K): not chosen for v1. Revisit if users struggle to find features.
- Exact accent color and brand name.
- Collaboration UI (cursors, presence, comments) patterns.

## 14. Taste log
Add one "do more" and one "do less" after every project. Change tokens one at a time and note the effect.

| Date | Project | Do more | Do less |
|---|---|---|---|
| 2026-11-25 | v1 setup | Calm canvas, tactile feedback | Permanent panels, extra options |
