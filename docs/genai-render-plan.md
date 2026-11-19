# Photoreal pictures of the garden — framework plan (gen-AI render)

Version 0.3 · 2026-11-14 · Status: **direction changed on 2026-11-14 (next section); first pieces are in the app ("Built so far" below), untested in a browser**. No render service is called anywhere; the project file format is unchanged (schema 5).

Read with `SPEC.md` (§13 3D, §13.5 already reserves "depth and flat-color ID masks for a future genAI render pass") and `DESIGN.md` (names). Skeleton code: `src/lib/render/` (map in its `README.md`).

---

## Direction as of 2026-11-14 (owner decisions — these override anything below that conflicts)

**Priority: consistency.** People will make many pictures from many angles over time. Trees and the house must not change between them. That rules out "repaint everything per picture" as the main path.

### The architecture now

1. **A library of frozen Gaussian-splat plants**, generated (not scanned): description + reference photos → one identity image → a single-image splat model on the owner's GPU (16 GB) → a `.ply` splat. One asset per species for now; instances are copies, rotated.
2. **The same assets are the 3D view** (as a view toggle). The garden can be orbited for free; nothing is "rendered" until wanted.
3. **Create a Picture** = the splat scene from a chosen camera, plus an optional AI pass at low strength that adds light, fills gaps and makes it read as a photo. It may not change what things are. Budget: about $0.10 per picture.
4. **Buildings:** a look generated once (from the owner's text and photos, or a generic house profile) and reused in every picture.
5. The original pipeline (guides, manifest, trust map, lowering, checks) stays as the machinery for step 3 and for matched photos. It is no longer the source of what plants look like.

**First target:** orbiting and aerial pictures of the owner's backyard. Matched photos come after.

**Open risk:** nobody has shown generated single-image splat trees that are species-accurate and hold up from 8 ft. The research support is for *captured* plants. Test before building the library: `scripts/splat-test/README.md`.

### Decisions

| Topic | Decision |
|---|---|
| Who uses it | The owner only, for now. No billing, no backend. The interface is still built as if for the public, casual to professional |
| Network | The old "no runtime network calls" rule is dropped |
| Budget | $10 for the whole project to start; about $0.10 per picture |
| Text + photos per object | Every object gets a description box and reference-photo uploads. Photos outweigh text; text outweighs the species default |
| What a reference photo means | Building: colors and style. Already planted tree: that exact tree. New plant: style only; the plan's numbers win |
| Buildings | Existing or Planned (the owner is planning a deck). No description or photo → one generic house profile, the same in every picture |
| Sizes in prompts | Only the plant's own size is ever written. No natural ranges ("15–25 ft"): a model anchors on any number it reads. Done in code 2026-11-14 |
| Kept pixels | If the app restores trusted pixels, there must be an interactive switch between the model's raw output and the final result |
| A/B and editing | Pictures are stored as layers (base, raw output, final, per-object masks) so they can be compared and adjusted without paying for a new render |
| Photo match | Consumer-grade: place where you stood and which way you faced, plus at least two pins. Always gives a best guess, never blocks, refine later. Uses every clue (EXIF lens, time, compass; level camera; built-in depth estimation). Solver built (`photoMatchEasy.ts`); no UI yet |
| Cleanup | Fire and forget: no brushes for now. Depth estimation and segmentation run automatically |
| Stale scans and photos | Trust by permanence: Buildings and hardscape are protected; loose or changeable things (weeds, debris, dead twigs, scan blobs) are cleaned by default. Unmentioned scan vegetation inside a Garden area is removed |
| Outside Garden areas | Never touched. Potted plants must be in the plan to appear |
| Repair by region | Wanted; also the owner's tool for tuning prompts |
| Light | Final pictures: one hour after sunrise, solar noon, one hour before sunset. Test assets: noon only |
| Season and age | Now: summer or the fruiting season, mature size. Later: Year 1, 2, 3…; dormant / lush / flower / fruit |
| Orientation | Any phone-style picture can be portrait or landscape |
| Name | The step and the button are both "Create a Picture" |
| Reactive plants (later) | Plants that lean to light, crowd neighbors or decline in a bad spot. Frozen splats cannot do this; that library would be rebuilt as branch skeleton + leaf instances. Accepted for now |

### Why not the other routes

- **Scanning real trees:** most accurate, but the owner has no access to mature specimens.
- **A whole-yard "world model" service:** consistent, but it decides the layout itself; the plan must. About $1.20 per world at World Labs' API rates.
- **Skeleton + leaf instances now:** the right format for reactive plants, but slower to first result.

### Built so far (2026-11-14)

In the app (needs `npm install` once for the splat renderer; none of it has been run in a browser yet):
- **Plant library** in `public/splats/` with a stand-in model for all 11 species, and `npm run splat:add -- file.ply --species <id>` to add a real one (cleans junk blobs, finds up, measures, registers).
- **Layers → 3D view → Plant models:** trees drawn as their library model at the plan's position and canopy width.
- **Create a Picture** (3D view, top right): from above, an 8-picture orbit or the current view; morning, midday, evening or all three; landscape, portrait or square. Saves PNGs of the 3D view. No AI pass yet.

As tested library code, not in the UI yet: easy photo match (stand point, direction, 2 or more pins), picture layers with the raw / final / discarded switch and A/B slider, per-object adjustments, repair by region, descriptions and reference photos with the fixed generic house, depth alignment for photos.

Still to do, in order: check the three items above in a browser; judge the first real splat; AI pass on a captured picture (stores layers, shows the switch); editing UI for descriptions and photos; repair-by-region UI; matched photos.

### Next steps

1. One-tree test (owner's GPU, under $1): `scripts/splat-test/`.
2. If it passes: identity images and splats for the 11 species; splat toggle in the 3D view (Spark renderer for three.js).
3. Create a Picture from the splat scene: aerial and orbit cameras, three light settings, optional AI pass, layers, raw/final switch.
4. Then: Building looks, repair by region, matched photos.

---

## 0. The plan in ten lines (written 2026-11-13, before the direction change)

1. **The app decides the layout; the AI only decides what things look like.** The app renders "guide images" (depth, object IDs) from the exact camera, and writes a list of what is in the frame. The AI is never asked where anything goes.
2. **Every pixel has a trust value.** Keep (real photo), clean up (scan), or repaint (plan object). One map covers all three kinds of site: photo, scan, nothing.
3. **Kept pixels are copied back by the app, bit for bit.** The AI cannot repaint the house in a matched photo, whatever it returns.
4. **Species realism comes from data, not from hoping the model knows a Reed avocado.** A per-species look file plus computed scale cues (leaf size vs canopy size, trunk thickness, "mature tree kept small by pruning").
5. **Season is computed.** Leaf-off months, flowering and fruit come from `species.json` and the shot's date. No blossom in August.
6. **Shadows are computed.** The sun position is already known; the prompt states it and the guide images carry it. For photos, the app can darken the ground itself.
7. **Photo matching = pins.** Mark 4–6 spots in a photo and on the plan; the app solves where the camera stood. Built and tested (on synthetic photos).
8. **The render service is a plug.** One interface, capabilities declared, the request is translated per service, and what was lost in translation is reported with the picture.
9. **Check, then repair by region.** The ID image says which pixels are which tree, so one wrong tree can be redone alone.
10. **Before choosing a service: export packets and compare by hand** on your own yard (phase R1–R2). Services change monthly; the framework should not care.

---

## 1. Words used here

| Word | Meaning |
|---|---|
| **Shot** | A saved camera (from above, standing in the garden, or matched to a photo) plus a date and time. |
| **Guide pass** | An image the app renders from the shot's camera to pin the layout down: `depth` (distance per pixel), `instanceId` (one flat color per object), `semantic` (one color per kind of thing). |
| **Base image** | What the place looks like today from that camera: the matched photo, the scan, the aerial photo, or just the plain 3D view. |
| **Manifest** | The written list of what is in the frame: species, sizes, season, materials, sun. |
| **Trust map** | Per pixel, how much of the base image must survive: 1 keep, 0 repaint, between = "real but damaged, clean it". |
| **Packet** | Shot + guide passes + manifest. The only thing a service ever receives. |
| **Inpainting** | An AI repaints only a masked part of a picture. |
| **ControlNet** | An add-on that makes an image model obey a guide image (depth, edges, segmentation). |
| **Instruction editor** | An image model you give a picture and a sentence ("add a fig tree here"). Strong knowledge, loose geometry. |
| **EXIF** | Data a phone stores inside a photo: lens focal length, time, sometimes GPS and compass heading. |

---

## 2. What you asked for → how the framework answers

| You asked | Answer in this framework |
|---|---|
| Photoreal snapshot of the planned garden | Shot → packet → render service → picture, stored with the project |
| Works without an ortho photo or a 3D scan | Four site levels (§6). With nothing, the plain 3D view is the base and everything is painted; with one phone photo, photo matching gives the best result of all |
| "Simple form of photo matching" | Pins: photo spot = plan point. Solver built (`photoMatch.ts`). Fallback: nudge sliders over a wireframe (§7) |
| Uses all 3D locations | Guide passes come from the same three.js scene as the 3D view; the manifest's screen positions come from the same camera math |
| Knows what species look like; believable, not Etsy/Pinterest | Species look file + scale cues + a "natural photo" style with an explicit do-not list (§5) |
| Canopy size means something for a mature tree of that species | Size class per plant: natural / kept small by pruning / pruned hard / oversized, written into the description (§5.2) |
| Uses the scan if present and cleans junk foliage and noisy geometry, staying accurate | Scan = base image with medium trust: "keep shapes, positions, colors; repair scan damage". Rules for scan vegetation the plan does not mention (§8) |
| Aerial and first-person | Shot kinds `aerial`, `standing`, `matched` (§4) |
| External service, not implemented now | `RenderProvider` interface + a stand-in that needs no network (§10) |

---

## 3. Pipeline

```
Shot ──► Manifest (from the plan alone: what is in view, sizes, season, sun)
  │
  ├──► Guide passes (three.js, same camera): beauty · base · depth · instanceId
  │        └─► manifest tightened: real pixel counts, hidden objects dropped
  │        └─► Trust map (from instanceId + what kind of base image this is)
  │
  ├──► Prompt (manifest → plain text sections; tiny plants folded into a count)
  │
  ├──► Lowering: translate the packet to what this service accepts; record what was lost
  │
  ├──► Render service  (stages: plate → plants → refine)
  │
  ├──► Composite: kept pixels restored from the base, exactly
  │
  └──► Checks → repair failed regions → store picture + packet hash + what was sent
```

Implemented in `pipeline.ts` (`renderShot`), with the browser part (drawing guides) and the network part (the service) passed in, so it runs in unit tests.

**Three stages per picture**

- **Plate**: clean the site only (scan cleanup, remove what the plan replaces). No new plants. Cached per shot, so it is paid for once and stays identical while the plan changes.
- **Plants**: put the plan's objects into the plate.
- **Refine**: redo regions that failed a check; upscale.

---

## 4. Shots

| Kind | Camera | Default lens | Notes |
|---|---|---|---|
| From above (`aerial`) | Looks down ~40° at the whole plan; heading selectable | 40° vertical | Easiest case. With an aerial photo or scan, most of the frame is real |
| Standing (`standing`) | "Stand here, look there" on the plan; eye 1.6 m above the ground | 55° vertical (≈ phone main camera) | Uses the project Ground for height |
| Matched photo (`matched`) | Solved from pins | From EXIF if present | The photo is the base image |

- A shot stores its own date and time, defaulting to the Sun tab's scrubber. **A matched shot defaults to the photo's own date and time**, so the photo's existing shadows and season agree with what gets painted in. Changing it means relighting a photo, which is unreliable; allow it with a warning.
- Shots are saved in the project (later, §13), so the same view can be re-rendered after the plan changes: before/after for free.
- Night: not supported at first (the manifest marks it; the prompt falls back to dusk).

---

## 5. Making plants believable

### 5.1 Why the obvious approach fails

Feed an AI the current 3D view (ellipsoid trees) and a prompt, and three things go wrong:

1. **Lollipops.** Depth-guided models copy the ball shape. Every tree becomes topiary.
2. **Generic trees.** "Avocado tree" gives a stock tree. Cultivar differences (Reed: round green fruit; Fuerte: pear-shaped) are lost, and a 10 ft avocado is drawn as a 30 ft tree shrunk down.
3. **Decoration.** Yard-AI tools add flowers, pots, string lights and lawn everywhere, because their training pictures are staged. Existing consumer tools work this way: one yard photo in, a restyled yard out, driven by a style choice rather than a plan.

### 5.2 What the framework does instead

**Species look file** — `src/data/species-visual.json`, one entry per built-in species: botanical name, habit class (dome / upright / spreading / vase / shrub / vine), form, form when kept small, foliage, leaf length, bark, flowers (months + look), fruit (look + months visible), leaf-off look, and an `avoid` list of typical wrong renderings.

> **Status: unreviewed draft.** I wrote all 11 entries from general horticultural knowledge without checking sources. Every field is marked as an estimate. Same rule as `species.json` applies before use: a source per field (UC ANR, CRFG, grower pages). The mulberry entry inherits the open cultivar question.

**Scale cues, computed per plant** (`visual.ts` `describePlant`):

- Canopy width, overall height, clear trunk height, trunk thickness (default: canopy width / 18, `[DEFAULT]`).
- *Leaves across the canopy*: leaf size does not change with tree size, so "canopy ≈ 17 leaf-lengths across" tells the model how coarse the foliage must look. This is the main defense against shrunken-giant trees.
- **Size class** from `species.json`:

| Class | Condition | Words given to the model |
|---|---|---|
| natural | within `matureSpreadM` | natural, unsheared form |
| maintained | between `minMaintainableSpreadM` and the natural range | "a mature tree kept smaller by yearly pruning: compact dense crown, trunk and limbs thick for its size. Not a sapling, not a miniature of a big tree" |
| hardPruned | below `minMaintainableSpreadM` | stubby main limbs, tight regrowth |
| oversized | above the natural range | old, broad specimen |

**Season, computed** (`season.ts`): leaf-on from `leafOffMonths`; ripe fruit from `harvestWindows` (wrapping the new year); unripe fruit from the look file's `onTreeMonths` (an avocado carries next year's crop all winter); flowering from the look file. The description always states the negative too ("No flowers. No fruit.").

**Style: "natural photo"** (`config.ts` `STYLE_PRESETS.documentary`). Positive: unedited owner photo, everything in focus, mulch and bare soil between plants, nothing staged. Do-not list: any plant or object not in the list; furniture, lights, people; lawn or flowers where the plan says soil; out-of-season bloom; round or identical trees; golden-hour glow, shallow focus, HDR; changing buildings or the camera. The words are data so they can be tuned against test shots without touching code.

**Ground truth for ground.** Each drawn surface has a material phrase (lawn, gravel path, bed = "bare soil under wood-chip mulch, no plants unless listed"). Ground nobody drew on is stated explicitly, so the model has no blank area to decorate.

**Habit proxies (not built; phase R3).** For the guide passes only, replace the ellipsoid with a rough stand-in per habit class (dome, vase, upright oval…), with an irregular outline seeded from the plant's id so it is the same in every picture. Hard facts for a plant: trunk position, height, maximum spread. Soft: the exact outline. Until then, the lowering step should blur depth inside plant regions and keep it crisp on buildings and paving.

**Reference photos (later).** Several current services accept multiple reference pictures per request. A per-species set (whole tree, leaf, fruit, bark), owner-supplied or properly licensed, would do more for species accuracy than any wording. The look file has a slot for them.

### 5.3 What a prompt looks like

Real output of `compilePrompt` for a test yard, shortened:

```
SCENE
A photograph taken by a person standing in the garden, camera 1.6 m above the ground.
Mid August, 10:00 local time. Clear sky. The sun is at mid height (46 degrees up), behind and to the right; ...
Climate: USDA zone 10b, Sunset zone 24, latitude about 33 degrees north. Plants are at their mature size.

WHAT IS FIXED
The base image is a real photo of this place. Everything outside the listed objects stays exactly as photographed.
The guide images fix where every object is and how large. Do not move, add, remove or resize anything. ...

GROUND
- [object 2] "Lawn 1": mown lawn.
- [object 3] "Path 1": gravel path, 3.3 ft wide.
- Ground inside the garden with nothing drawn on it: bare soil under a thin layer of wood-chip mulch.

PLANTS (2 in view, largest first)
2. [object 4] "Reed Avocado", 61 ft from the camera, centered near pixel 611,710: Reed Avocado (Persea americana
   'Reed'). Canopy 3.0 m (10 ft) wide, 3.8 m (13 ft) tall overall, clear trunk 0.6 m (2 ft) about 7 in thick. Leaves
   are 4-10 in long, so the canopy is about 17 leaf-lengths across. This is a mature tree
   kept smaller than its natural size by yearly pruning ... Not a sapling, not a miniature of a big tree. ... Ripe fruit: large,
   round, softball-sized ... A realistic amount, partly hidden by leaves. Avoid: pear-shaped or black fruit (that is
   Hass); a tall bare trunk with a small crown on top.
```

Object numbers match the colors of the ID guide, so a service that accepts per-region prompts gets the same text per region.

---

## 6. Four levels of site knowledge

The base image is the best available source per shot. Levels combine (a scan plus a matched photo is common).

| Level | You have | Base image | Trust (keep ← → repaint) | What the AI invents | Expect |
|---|---|---|---|---|---|
| 0 | Only the drawn plan | Plain 3D view | Everything repainted | House look, fences, surroundings, sky | Good garden, generic house. Label it as such |
| 1 | Aerial photo (background image) | Photo draped on the ground | Roofs and ground mostly kept in aerial shots | Walls in oblique and standing shots | Aerial shots good; standing shots like level 0 with true ground colors |
| 2 | 3D scan | Scan rendered from the camera | Nothing kept as-is; buildings high, vegetation low | Detail lost by scanning | All views work; depends on cleanup (§8) |
| 3 | A phone photo, matched | The photo | Everything kept except where the plan adds or replaces | Only the new plants and surfaces | Best realism. One viewpoint per photo |

Starting trust values are in `trust.ts` (`TRUST_TABLE`, all `[DEFAULT]`, to be tuned in R2).

**Level 0 honesty.** With no photo, the house is invented. Two options: (a) plain neutral walls and roof, the default in the skeleton's prompt; (b) let the owner type a one-line look per Building ("white stucco, red tile roof"). Either way the picture should carry a small note: "Buildings are illustrative."

---

## 7. Photo matching

**Goal:** given a phone photo of the yard, find where the camera stood, where it pointed and how wide its lens is, so the app can render the plan from exactly that view and paint the new plants into the photo.

### 7.1 How the owner does it ("Match my photo")

1. Add a photo. The app reads EXIF: lens (35 mm-equivalent focal length), date and time, compass heading if present. GPS is stripped and never sent anywhere.
2. Click the plan: "I stood about here."
3. The photo appears with the plan's wireframe (Buildings, Garden areas, Already planted trees) drawn over it from the current guess.
4. Drop **pins**: click a spot in the photo, then the same spot on the plan. Good pins: a building corner at the ground, a roof corner (height = the Building's height), a fence post, the foot of an existing tree. The wireframe snaps into place as pins are added.
5. The app shows the fit error in pixels and flags a pin that looks misplaced. Done when the wireframe sits on the photo.

**How many pins:** 3 with EXIF lens + "stood here"; otherwise 4; 5–6 recommended. At least one raised pin (a roof corner) if the lens is unknown — with all pins on flat ground and no lens data, lens width and distance cannot be told apart.

**Fallback with zero pins — "nudge mode":** sliders for turn, tilt, lens and height over the same wireframe. Enough when only one or two Buildings are drawn.

### 7.2 The math (built: `photoMatch.ts`)

- Unknowns: position (3), yaw / pitch / roll (3), focal length (1).
- Each pin gives two equations (its pixel error across and down).
- Least squares on the pixel errors (Levenberg–Marquardt, numeric derivatives), started from several guesses: the "stood here" point, or a ring of 16 positions around the pins, each with a few lens widths.
- Soft hints: stood-here point (±3 m), handheld height (1.6 m ±0.5), level camera (roll ±3°), EXIF lens (±8 %). Each costs as much as a pin being 4 px off per unit of doubt, so real pins override them.
- Output: camera, RMS error, per-pin error, warnings (`too-few-pins`, `flat-pins-unknown-lens`, `high-error`, `pin-behind-camera`), and a **suspect pin** found by leaving each pin out in turn. (A misplaced pin drags the whole fit, so the pin with the largest error is often not the wrong one; the first test caught exactly that.)

**Tested:** recovers a synthetic camera from 7 exact pins with no hints; from 4 pins with lens + stood-here; within 1 m and 2° with pins 3 px off; identifies a pin moved 250 px.
**Not tested:** real photos. Expect click error of 5–15 px and lens distortion (ignored; fine for a phone's main camera, wrong for the ultra-wide — warn when EXIF says < 20 mm equivalent).

### 7.3 Using the matched photo

- **Occlusion.** New plants must go behind the fence and in front of the wall. The plan knows Buildings, Ground and Already planted trees; it does not know the parked car. First version: plan geometry only, plus a brush to mark "this stays in front". Later: a depth-estimation service on the photo, scaled to the plan at the pins.
- **Removing what is there.** The plan cannot know the outline of an old shrub in the photo. First version: a "remove this" brush. Later: a segmentation service proposes regions; the owner taps what goes. Default is keep.
- **Shadows of new trees on the old ground.** Computed by the app (sun position × new objects), then multiplied into the photo before the AI step. Deterministic and physically right; the AI only has to blend.
- **Other viewpoints.** A matched photo can also serve as a *reference* picture ("this is what the house looks like") for a standing shot elsewhere in the yard.

### 7.4 Later, no pins

Automatic matching against the scan (feature matching between photo and scan render), or a vision model proposing pins for the owner to confirm. Not needed for a first version.

---

## 8. Scan cleanup

The scan is accurate in shape and color but ugly up close: melted edges, smeared textures, foliage as blobs. Goal: **the same place, re-photographed.**

**Per pixel, by what the plan says is there:**

| Pixel is | Treatment |
|---|---|
| Building (in the scan) | High trust. Keep outline, position, colors. Straighten edges, sharpen texture. The Building prism gives clean edges for the guides |
| Ground with a drawn surface | Low trust: becomes that surface's material |
| Already planted tree | Medium: regenerate as its species at the plan's size, keeping the scan's color and rough shape |
| Planned new tree / Grape row | Repaint |
| Scan vegetation the plan does not mention, **inside a Garden area** | **Removed by default** — the plan is what will be there. Option: keep |
| Scan vegetation outside Garden areas (neighbors, street trees) | Kept and cleaned |
| Everything else in the scan | Medium trust: cleaned |

**Finding unmentioned vegetation.** The scan's height grid already exists (`ground.ts`). Cells standing more than ~0.5 m above the bare ground (terrain model if drawn, otherwise a smoothed version of the grid), and not inside a Building, are "tall stuff". Cells not covered by an Already planted tree are the unmentioned ones. They can be drawn into the ID pass as their own class. (Not built; phase R5.)

**Staying accurate.** The plate stage is the risk: the AI may "improve" the house. Guards: depth and edge guides from the scan and the Building prisms; a check comparing roof outlines and average region colors before and after; the plate is cached, shown to the owner once per shot, and reused.

---

## 9. Checks and repair

| Check | How | Built |
|---|---|---|
| Kept pixels unchanged | By construction: the app copies them back | yes |
| Service drift in kept areas | Mean change before copying back. Predicts seams; a score for comparing services | yes (`qa.ts`) |
| Each planned plant is present, plausible species, plausible size | A vision model compares the result with the ID guide and the manifest, object by object | interface only (`VisionJudge`) |
| Nothing extra was added | Same judge: list objects not in the manifest | interface only |
| Building shapes survived cleanup | Edge / color comparison against the scan render | no |

**Repair by region.** The ID image doubles as a pick buffer: click a tree in the finished picture → the app knows which plan object it is → "this looks wrong" re-renders only that region. The same lookup lets the picture show a tree's name on hover. Cheap to build once the ID pass exists.

---

## 10. Render services

### 10.1 Three families (state of things, November 2026 — from a short web survey, to be verified in R2)

| | A. Instruction editors | B. Control-conditioned diffusion | C. Chained |
|---|---|---|---|
| Examples | Google's Gemini image models ("Nano Banana"), OpenAI GPT Image, Black Forest Labs FLUX.2 editing, Seedream | FLUX / Qwen / SDXL with ControlNet (depth, edges, segmentation) and inpainting, run through hosted APIs or ComfyUI | B for structure, A for the final look (or A then B for repair) |
| Input | Picture(s) + one prompt; many reference pictures | Picture + mask + guide images + prompts, seed | both |
| Layout obedience | Loose. No depth input | Strict | Strict |
| Plant knowledge | Strongest | Weaker | Strong |
| Mask | Mostly none | Yes | Yes |
| Plumbing | One HTTP call | A workflow to build and host | Most |

What the survey found, briefly:

- An Autodesk developer test rendered the same 3D scenes through Flux, Qwen and Gemini's image model. The two with ControlNet held the layout; the Gemini model, which has no depth input, gave no structural guarantee. Their conclusion: if the output must respect the geometry, depth guidance is still needed.
- A vendor survey of 36 hosted image-editing endpoints found only 3 that accept a mask file; the rest decide from the instruction what to change. (Vendor blog; indicative only.)
- Reference pictures: up to 14 per request are reported for Google's current image models (third-party documentation); Black Forest Labs documents up to 10 for FLUX.2 editing.
- A ControlNet for FLUX.2 [dev] with depth, edge and line inputs plus an inpainting mode is published with open weights.
- Rough prices seen (they move): about $0.03 per megapixel for FLUX.2 [pro]; $0.08–0.15 per 1K image for Google's models; about $0.22 for a high-quality 1024 px GPT Image edit.

### 10.2 What that means here

- **Matched photo (level 3):** family A is probably enough. The photo carries the geometry; the app restores everything outside the plan's regions; an annotated picture stands in for the mask. Cheapest to try first.
- **Plain 3D or scan (levels 0–2):** expect to need B or C. With no real photo, only guide images hold the layout.
- **Do not pick yet.** Run the comparison in R2 on your own yard.

### 10.3 The interface (built)

`RenderProvider` = `capabilities` + `render(request)`. Capabilities: takes a base image? mask (none / all-or-nothing / soft)? which guides (depth, normal, semantic, edges)? per-region prompts? how many reference pictures? seed? size and prompt limits.

`lower(packet, prompt, capabilities)` translates:

| Service lacks | The app does instead | Reported as |
|---|---|---|
| Mask | Sends the base with numbered outlines; restores kept pixels afterwards | "takes no mask…" |
| Soft mask | Thresholds at one half | "all-or-nothing mask…" |
| Depth input | Relies on the base picture | "takes no depth image…" |
| Per-region prompts | One text with numbered objects | — |
| Long prompts | Folds small plants into a count, then cuts | "description was cut…" |
| Large pictures | Renders smaller, upscales | "renders at most N px…" |

Every picture is stored with its `degraded` list, so a weak result can be traced to a cause.

`providers/mock.ts` is a stand-in: no network, tints the repaint regions green. It lets the whole flow and the UI be built before any service exists.

### 10.4 Cost and speed (estimate)

A final picture = plate (once per shot) + plants + maybe one repair + upscale: roughly **$0.10–1.00** and **20 s–3 min**, depending on family and size. Offer a cheap fast "draft" and a "final".

---

## 11. Consistency

Problem: two pictures of the same garden must show the same fig tree; and re-rendering after moving one tree must not change everything else.

| Tool | Effect |
|---|---|
| Cached plate per shot | Background identical across re-renders |
| Seeds: one per project, one per plant (from its id) | Same plant tends to look the same, where the service supports seeds |
| Edit, don't regenerate | After a small plan change, re-render only changed regions of the previous picture (the ID passes of old and new plans say which) |
| Plant portraits (later) | One reference picture per plant, generated once, passed to every shot |
| Hero-first (later) | Render the aerial shot first; use it as a reference for the others |

Packet hash (`pipeline.ts` `packetHash`): changes when anything a service would see changes. A stored picture whose hash no longer matches the plan gets an "out of date" badge.

---

## 12. Privacy, network, keys

- **SPEC §1 says "no runtime network/API calls".** This feature needs an exception: *only when the owner presses the button, only the packet, and the app shows what will be sent first.* Everything else stays offline. To be recorded in `DECISIONS.md` when wired in.
- **The packet never contains** the address, the location label, coordinates, or EXIF. The manifest carries climate only (USDA zone, Sunset zone, latitude rounded to a whole degree). A unit test asserts this.
- A photo of your house is still personal. Use API tiers that do not train on inputs; say which service gets it.
- **Keys.** Browser code cannot hold an API key safely, and most services block direct browser calls. Local use: a small local proxy (a Vite dev-server route reading a git-ignored `.env.local`). For other people: a hosted backend with accounts and spending limits — a different product stage (open question 1).

---

## 13. App changes (when wired in)

**Interface (DESIGN vocabulary).** Call it **Picture**.

- Getting started gets a last step: "Create a Picture" (same name as the button).
- Inspector tab **Pictures**: saved views as thumbnails; "+ New picture" → *From above* · *Standing in the garden* · *Match my photo*.
- Per picture: date and time (from the Sun scrubber), **Make picture**, progress, result with a before/after slider (plain 3D ↔ picture), "Out of date" badge, click a tree → "Redo this one".
- Before the first send: a sheet showing the exact images and text that leave the computer.

**Data (schema 6, not done now).** `Project.shots?: Shot[]` (camera, date, pins; small). Photos and finished pictures in the browser's IndexedDB like the scan, optionally in the `.plants` zip. Possibly `Structure.look?: string` and a "planned / existing" flag on Buildings (today a Building is assumed to exist).

**Scene3D.** Tag each object's top-level mesh or group with `userData.renderId`; expose the renderer and scene to `guides.three.ts`.

---

## 14. What exists now

`src/lib/render/` — 16 TypeScript files, ~1,370 lines, plus `src/data/species-visual.json` and 27 unit tests in `tests/render-*.test.ts`. With them added: 123 tests pass (96 before), `tsc` clean, build OK. These checks ran on a copy of the repo in a Linux sandbox; your `node_modules` was not touched, and they have not been run on Windows. **No existing file was changed.**

| Real and tested | Typechecked only | Not started |
|---|---|---|
| Camera math; standing / aerial shots | `guides.three.ts` (beauty, base, depth, ID passes) — never run in a browser | Any real service |
| Photo-match solver | | UI |
| ID colors; season; size class; plant descriptions | | Habit proxies; semantic, shadow, annotation passes |
| Manifest (with the privacy test); prompt | | Scan-vegetation detection |
| Trust map; compositing; drift check | | Vision judge; region repair |
| Lowering; stand-in service; `renderShot` end to end | | EXIF reading; storage; schema 6 |

---

## 15. Phases

| Phase | Deliverable | Done when |
|---|---|---|
| **R0** | This plan + skeleton | ✔ |
| **R1 Guides + export** | `guides.three.ts` running; semantic + annotation passes; **"Export render packet" (.zip: images, manifest.json, prompt.txt)**; saved shots (aerial, standing) | A packet from your yard opens as correct images; ID colors decode to the right objects (Playwright test) |
| **R2 Service comparison** | 3 test shots × 3–4 services, by hand or small scripts, scored with §16 | A written choice: service(s) per site level, measured cost and time |
| **R3 Aerial, end to end** | One real provider behind the local proxy; Pictures tab; storage; send-preview sheet; habit proxies | An aerial picture of your yard with every tree in the right place, right species, nothing added |
| **R4 Standing + matched photo** | Match-my-photo UI; EXIF; shadows multiplied in; keep/remove brushes | A matched photo with the planned trees painted in; house pixels identical to the original |
| **R5 Scan cleanup** | Plate stage; unmentioned-vegetation detection; shape/color check | A standing shot from the scan that reads as a photo, with the house recognizably yours |
| **R6 Checks + consistency** | Vision judge; click-to-redo; seeds; region re-render after edits; out-of-date badges | Moving one tree changes only that region |
| **R7 For other people** | Hosted backend, accounts, limits, reference-photo library | Out of scope until question 1 is answered |

R1 and R2 need no decision about services and cost nothing to build on. Do them first.

---

## 16. How to judge results (R2 and after)

**Test shots (your yard):** (1) aerial from the south-west; (2) standing on the patio looking at the main Garden area; (3) one matched phone photo.

**Score 1–5 each:**

| Criterion | Question |
|---|---|
| Layout | Is every object where the ID guide says? (overlap per object) |
| Count | Same number of trees as the plan? Nothing added? |
| Species | Would you recognize each tree? (you are the judge; blind, labels hidden) |
| Scale | Do sizes read correctly against the house and fence? |
| Site fidelity | Is the house still your house? (drift score, your eye) |
| Believability | Does it look like a photo you could have taken? Anything staged? |
| Artifacts | Seams, smears, impossible branches |
| Cost / time | Per final picture |

Keep the three packets as fixed regression inputs: when a service changes its model, re-run and compare.

---

## 17. Risks

| Risk | Mitigation |
|---|---|
| Lollipop trees from ellipsoid guides | Habit proxies; soft depth on plants; "avoid" lines |
| Cultivar-level accuracy is beyond the models | Look file + reference photos; accept "right species, right fruit" as the bar |
| Scale drift | Leaf-count cue, trunk thickness, known-height objects in frame, judge check |
| Added decoration | Explicit ground statements, do-not list, judge check, restore kept pixels |
| Photo match off by a few degrees → trees float | Wireframe overlay must look right before rendering is allowed; show RMS |
| Scan cleanup changes the house | High trust + edge guides + shape check + owner approves the plate once |
| Seams at kept/repainted borders | Feathered edge, color matching (not built) |
| Services change or disappear | Capability-based adapters; fixed test packets |
| Cost surprises | Draft/final, cached plate, region-only re-renders, cost shown before sending |
| Privacy | §12 |
| The picture promises what the garden won't deliver | Caption: "Illustration at mature size." Season and fruit from data, not from flattery |

---

## 18. Alternatives considered

- **Asset-based rendering** (Unreal via the existing JSON export, or a glTF plant library in three.js). Deterministic, consistent from every angle, can move. But needs a 3D model per species per size (no Reed avocado asset exists off the shelf), and still looks computer-made without much work. Gen-AI gets species coverage for free. Possible later hybrid: asset render as the base, AI as a light realism pass.
- **AI-generated 3D** (image-to-3D per plant, or a generated scene). The eventual answer to consistency and walkthroughs. Not dependable enough today to plan around; the guide-pass pipeline carries over to it.
- **Video.** Later; same packets, per frame.
- **Prompt-only on a screenshot.** What most yard-AI tools do. Rejected as the main path: no control over layout or content. It survives here as the "family A" lowering with the app restoring kept pixels.

---

## 19. Questions for you (answered 2026-11-14; see the decisions table at the top)

1. **Who are "people"?** You alone with your own API key (local proxy is enough), or a product others use (needs a backend, accounts, billing)? This decides R7 and how keys are handled.
2. **OK to amend "no runtime network calls"** to "none except a render the owner starts, after seeing what is sent"?
3. **Budget and patience per picture?** (e.g. ≤ $0.50 and ≤ 2 min for a final.) Decides service family and stages.
4. **No photo of the house:** invent a plain neutral house, or let the owner describe each Building in a line?
5. **Scan vegetation inside a Garden area that is not marked Already planted:** remove by default (my assumption), or keep?
6. **Is "mature size only" right for pictures**, or do you also want "at planting" / "year 5" later? (The size-class logic extends to it.)
7. **Do you have a GPU machine?** A local ComfyUI setup would make family B free to run and private.
8. **Buildings:** are all drawn Buildings existing ones? A planned shed or pergola needs a flag, or it will be treated as real in photos.

---

## 20. Doc changes to make when this is wired in (not made now)

- `SPEC.md`: new section for Pictures; amend §1 non-goals (network exception); §13.5 "depth and ID masks" moves from deferred to built at R1.
- `DECISIONS.md`: dated entry for the choices in §0, the trust defaults, and the answers to §19.
- `CLAUDE.md`: add `src/lib/render/` and `species-visual.json` to the file map; rule "nothing in `lib/render` may send the address or coordinates".

**Spec drift noticed while reading the code** (unrelated to rendering; SPEC is meant to be "as built"): `config.ts` snaps placements to 2 in (SPEC says 3 in) and passes rules within 1.5 in (SPEC and CLAUDE.md say 1 mm); `species.json` has Rose and Lavender Lady Lilac (not in SPEC §6.2); `types.ts` has `conformToModel`, `ignoreSpacing` and `speciesOverrides` (not in SPEC §5).

---

## Sources (web survey, 2026-11-13)

- Autodesk Platform Services, "Do you still need ControlNet? Testing next-gen models on Viewer scenes": https://aps.autodesk.com/blog/do-you-still-need-controlnet-testing-next-gen-models-viewer-scenes
- Atlas Cloud, "The best AI inpainting tools in 2026" (vendor survey of 36 endpoints): https://www.atlascloud.ai/blog/tips/best-ai-inpainting-tools
- fal, "10 best image-to-image APIs in 2026" (capabilities, prices): https://fal.ai/learn/tools/best-image-to-image-apis-2026
- fal, "10 best image editing tools & models in 2026": https://fal.ai/learn/tools/ai-image-editing-tools
- Atlas Cloud, "Best AI image editing models in 2026" (prices): https://www.atlascloud.ai/blog/best-ai-image-editing-models-2026
- Black Forest Labs, FLUX.2 overview: https://docs.us.bfl.ai/flux_2/flux2_overview
- Google, Gemini API image generation: https://ai.google.dev/gemini-api/docs/image-generation
- Scenario, Gemini image models (reference-image limits): https://help.scenario.com/articles/7568607761-gemini-image-models-nano-banana-family
- alibaba-pai, FLUX.2-dev-Fun-Controlnet-Union: https://huggingface.co/alibaba-pai/FLUX.2-dev-Fun-Controlnet-Union
- Axotopia, "Structural rails for consistent multi-view architectural visualization" (semantic masks + depth + edges): https://axotopia.substack.com/p/coercing-ai-compliance-structural
- Consumer yard-AI tools (photo in, restyled yard out): https://visualizee.ai/try/ai-landscape-design · https://fast.io/resources/best-ai-for-landscape-design-2026/
