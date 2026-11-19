# src/lib/render — gen-AI render pipeline (skeleton)

Turns a saved camera ("shot") of the garden into a photorealistic picture by handing a render service the app's own
guide images plus a written list of what is in the frame. **Design, phases and open questions: `docs/genai-render-plan.md`.**

Status (2026-11-14): the direction changed to a **library of frozen splat plant models** used by the 3D view and by
pictures (plan doc, top section). Wired into the app: the plant-model view (`splat/`, `components/SplatPlants.tsx`,
Layers → 3D view → Plant models) and a first "Create a Picture" that photographs the 3D view
(`components/PictureTaker.tsx`). Everything else is still library code with tests, not reachable from the UI. No
render service is called anywhere. The project file format is unchanged (schema 5).

| File | What it does | State |
|---|---|---|
| `types.ts` | Shot, camera, guide passes, manifest, packet, provider interface, outcome | done |
| `config.ts` | Defaults, surface materials, semantic colors, the "natural photo" style words | done; values are `[DEFAULT]` |
| `camera.ts` | Pinhole camera in the plan frame: project, standing / aerial shots, hand-off to three.js | tested |
| `photoMatch.ts` | Solve the camera of a photo from pins (photo point = plan point) | tested on synthetic photos |
| `ids.ts` | Colors of the object-ID guide pass, and back | tested |
| `season.ts` | Leaf / flower / fruit state for a month | tested |
| `visual.ts` + `src/data/species-visual.json` | How each species looks; size class; the per-plant description | tested; **the data is an unreviewed draft** |
| `manifest.ts` | What is in the frame (no address, no coordinates); tightened by the ID pass | tested |
| `prompt.ts` | Manifest -> the text a service gets | tested |
| `trust.ts` | Per pixel: keep / clean up / repaint; puts kept pixels back bit for bit | tested |
| `provider.ts` | Service capabilities, `lower()` = translate a packet to one service, registry | tested |
| `providers/mock.ts` | Stand-in service (tints repaint areas, no AI) | tested |
| `qa.ts` | Kept-pixel drift; `VisionJudge` interface for later | drift tested |
| `pipeline.ts` | `renderShot()`: the whole chain with the browser and network parts passed in | tested with the stand-in |
| `guides.three.ts` | Draw beauty / base / depth / ID passes with three.js | **typechecked only, never run** |

| `photoMatchEasy.ts` | The consumer flow: "stood here, facing there" + 2 or more hand-placed pins; always answers, with a quality and a plain message; a pin that does not fit is named and left out | tested on synthetic photos |
| `shots.ts` | Orbit ring, from-above shot, landscape / portrait / square, morning / midday / evening times | tested |
| `capture.ts` | Which piece of the 3D canvas is the shot, and the lens to use while capturing | tested |
| `layers.ts` | A picture as layers (base, raw, final, masks): raw / final / discarded views, A/B slider, per-object adjust | tested |
| `repair.ts` | Repair by region: mask from a box, loop or object; the padded piece to send; soft paste-back that keeps trusted pixels | tested |
| `looks.ts` | Per-object description + reference photos; what a photo means per kind of object; the one generic house | tested; no editing UI yet |
| `depth.ts` | Tie a depth estimate of a photo to meters; which planned pixels are hidden behind real things | tested; no estimator bundled |
| `comfy.ts` | The AI pass: the ComfyUI graph (light redraw, optional structure lock, masked repair) and the HTTP client | graph and client tested with a fake; **never run against a real ComfyUI** |
| `pictureStore.ts` | Saved pictures and their layers in IndexedDB | used by the studio; checked in a browser |
| `splat/ply.ts` | Read / write splat `.ply` files | tested |
| `splat/cloud.ts` | Which way is up, ground, trunk, height, canopy width; junk-blob cleanup | tested on rule-drawn trees only |
| `splat/library.ts` | Library format; which model a plant gets; placement at the plan's position and canopy width | tested |
| `splat/scene.ts` | The whole garden as placements | tested |
| `splat/procedural.ts` | Rule-drawn stand-in trees | tested |
| `splat/spark.three.ts` | Draw placements with Spark | **typechecked and bundled only, never run in a browser** |

Tests: `tests/render-*.test.ts` (69 tests). Scripts: `scripts/splat/` (add a model, make stand-ins).

Not verified anywhere: anything that needs a browser (`guides.three.ts`, `splat/spark.three.ts`, `SplatPlants.tsx`,
`PictureTaker.tsx`), and the measuring code on a real generated splat.
