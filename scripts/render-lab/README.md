# Render lab — identity images for the plant library

Makes the one picture per species that the splat model turns into a `.ply` (`scripts/splat-test/README.md`), and
answers "which image service is best for this". Same prompt → three services → pick a favorite → tweak the
description → regenerate. Nothing here is part of the app.

## Setup (once)

1. `npm install` (adds `sharp`, which forces every image to the same size and format).
2. Copy `scripts/render-lab/.env.example` to `scripts/render-lab/.env` and paste the keys you have
   (Google AI Studio, OpenAI, Black Forest Labs). A missing key just skips that service.
3. Check `providers.json`: model ids were current on 2026-11-16 and change often.

## Loop

```
npm run lab:generate -- reed_avocado          # 3 images (one per service), ~$0.30
npm run lab:review                            # open http://127.0.0.1:7788 (answers this computer only)
```

In the review page, per plant: every run is a row with one image per service. Click **★** on the best one, score
each image 1–5 (species = looks like the real plant; clean = background/light/framing as asked; splat = how the `.ply`
turned out, filled in later), add a note. Open **Plant description**, edit the words, and press **Regenerate**
(all services, or only one). Tick *use favorite as reference image* to hand the favorite to the services as a
picture to match, which keeps a look you like while you fix details.

The scoreboard at the top counts favorites and averages scores per service. That is the answer to "best service":
after a few plants, one column wins or it doesn't.

Other commands:

```
npm run lab:generate -- --all                        # every built-in species
npm run lab:generate -- reed_avocado --provider bfl --count 3   # three tries on one service
npm run lab:generate -- reed_avocado --ref out/reed_avocado/r2-gemini.png
```

## What goes in the prompt, and where to change it

```
prompt = style.preamble("{plant}" ← first sentence of the subject)
       + the rest of the subject
       + style.view + style.light + style.background + style.season + style.finish + style.negative
```

- **Subject** (per plant, `out/<plant>/state.json`): what the plant is and looks like. First draft comes from
  `species.json` (its own size: canopy width and height from the plan's default, never a range) and
  `species-visual.json` (form, foliage, bark, fruit, "avoid" list). Edit it in the review page.
- **Style** (shared, `style.json`): size, view, light, background, season, finish, negatives. This is what makes all
  images uniform for the splats. **Edit it, bump `version`, regenerate.** Every image records the style version it was
  made with, so after the first `.ply`s you can tell which style produced the good ones.

Start values and why: square 1024, long lens from eye level (the splat model guesses depth better with less
perspective), overcast shadowless light (light is baked into the splat, so flat is right), uniform light gray
everywhere (the splat tool's background removal needs a clean edge; gray avoids blown-out white halos), nothing on
the ground (anything there becomes part of the tree).

## Files

```
scripts/render-lab/
  style.json        shared look, versioned
  providers.json    model ids, rough cost per image, env key names
  .env.example      copy to .env and add your keys
  .env              your keys (git-ignored)
  lib.ts            prompt building, state, normalizing
  providers.ts      one adapter per service (Gemini generateContent, OpenAI images, BFL submit + poll)
  generate.ts       the batch command
  review.ts         the review page (plain Node http server, no dependencies)
  out/<plant>/      r<run>-<service>.png + .json (exact prompt, model, seed, time, cost) + state.json (favorite, scores, subject)
```

A run number groups the images made from one prompt at one time; regenerating always starts a new run, old runs are
kept. The seed is recorded where the service has one (BFL only).

## When the favorite is chosen

```
npm run splat:add -- "scripts/render-lab/out/reed_avocado/r3-bfl.png" ...   # no: the .ply, after TripoSplat
```

Feed the favorite PNG to TripoSplat, judge the `.ply` as in `scripts/splat-test/README.md`, write the splat score
back in the review page. If splats from one style version are consistently soft or hollow, change `style.json`
(more side view, more margin, different gray) and regenerate only the plants that failed.

## Adding a service

Add a function to `providers.ts` that takes `{ prompt, width, height, seed?, referenceImage? }` and returns bytes,
register it in `providers`, add its id to `PROVIDERS` in `lib.ts` and an entry in `providers.json`. The local
ComfyUI (`scripts/comfyui/`) would be a free fourth one: POST a workflow to `http://127.0.0.1:8188/prompt`.
