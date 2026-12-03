# One-tree splat test

**Question to answer:** does a Gaussian-splat tree *generated from one image* look like its species and hold up from 8 ft and from above? The whole library idea (`docs/genai-render-plan.md`, "Direction as of 2026-11-14") depends on the answer. Cost: your GPU time; $0 otherwise.

Nothing here is part of the app. The script has not been tested on Windows.

## 1. Make the identity image (you, any image generator)

One picture of one tree. What matters for the splat model: the **whole tree in frame**, **nothing else** in the picture, **flat even light** (light gets baked into the splat), plain background.

Prompt (Reed avocado; change the sizes to your plan's):

```
A photograph of one single mature Reed avocado tree (Persea americana 'Reed'), the entire tree visible from the
ground to the top with empty space around it, centered. The tree is about 10 feet wide and 13 feet tall: a mature
backyard tree kept compact by yearly pruning, with a dense upright oval crown, foliage down to about knee height, and
a gray-brown trunk about 7 inches thick, clear of branches for the first 2 feet. Large leathery elliptical leaves
4 to 10 inches long, dark glossy green, hanging slightly. A modest number of large round green avocados the size of a
softball hanging on long stems, partly hidden by leaves. Seen from eye level, slightly to one side. Soft, even
midday light with no strong shadows. Plain light-gray studio background, plain light-gray floor, no other plants, no
grass, no people, no pots, no buildings, no text. Sharp focus everywhere, true-to-life color, not stylized.
```

- Square, 1024 px or larger. PNG or JPG.
- Make 3–4 and pick the one that looks most like a real Reed avocado to you. That judgment is half the test.
- If you have a photo of a real one you like, use it as a reference in the generator.
- Reject pictures where the tree is cropped, casts a hard shadow, or has ground cover around the trunk.

## 2. Install and start TripoSplat

Needs: an NVIDIA GPU (yours has 16 GB; the model is reported to need about 8–10 GB), git, Python 3.10+, about 8 GB of disk.

```
powershell -ExecutionPolicy Bypass -File scripts\splat-test\setup-triposplat.ps1
```

It installs into the folder named by `$InstallDir` at the top of the script and prints an address like `http://127.0.0.1:7860`. Open it in your browser. Run the same command later to start it again.

## 3. Make the splat

In the page: upload the image, set **Number of Gaussians to the maximum (262,144)**, generate, download the `.ply`.

Make two more with lower counts if you are curious how it degrades; lower counts are what a browser scene with a dozen trees can afford.

## 4. Look at it

Open https://superspl.at/editor and drag the `.ply` in (it stays on your computer). Then:

| View | Check |
|---|---|
| From above, 30–60 ft | Reads as a real tree crown? This is the aerial case |
| Orbit at ~25 ft | Does the back and far side look like the same tree, or mush? |
| **From 8 ft, eye level** | Leaves, fruit, trunk: recognizable, or soft blobs? |
| Under the canopy | Holes, floating bits? |

The viewer has no scale. Judge distance by the tree: at "8 ft" the 13 ft tree should overflow the window's height.

## 5. Send back

- The identity image and the `.ply` (or screenshots of the four views).
- One line each: species right? good from above? good at 8 ft?
- Any red text from the script.

## What the result decides

| Result | Next |
|---|---|
| Good at 8 ft | Build the 11-species library this way; splat toggle in the 3D view |
| Good from above, soft at 8 ft | Library for aerial and orbit views; close pictures rely on the AI pass |
| Wrong species or mush | Try a second model (Idol: needs a free Hugging Face account and accepting two model licenses), then a 3D-mesh generator, before giving up on generated assets |
