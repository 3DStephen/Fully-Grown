# The AI pass (ComfyUI)

The picture studio (3D view → Pictures) sends a picture to **ComfyUI**, a free program that runs image models on your
own graphics card. Nothing leaves the computer and nothing costs money.

## Set up (once)

```
powershell -ExecutionPolicy Bypass -File scripts\comfyui\setup-comfyui.ps1
```

It installs ComfyUI to the folder named by `$InstallDir` at the top of the script, downloads two starter models (about 9.5 GB) and starts ComfyUI. No
Hugging Face account is needed for these two. The script has not been run on Windows yet; if a step fails, paste the
message.

## Every time

1. Start ComfyUI: `run_nvidia_gpu.bat` in the `ComfyUI_windows_portable` folder inside that install folder. Leave its window open.
2. Start the app with `npm run dev` as usual (restart it once after this update: the dev server now forwards
   `/comfy` to ComfyUI on port 8188).
3. 3D view → Create a Picture → the studio opens → Run the AI pass.

## Other models

Any model file ComfyUI can load as a "checkpoint" works: put it in `ComfyUI\models\checkpoints`, press Check again,
pick it in the studio. Structure-lock models go in `ComfyUI\models\controlnet` and must match the model family
(an SDXL lock for an SDXL model). Models that come as several files (FLUX.2, Z-Image, Qwen) need a different graph
and are not supported by the studio yet.

Do not run ComfyUI's `update` scripts unless something is broken: on RTX 50-series cards an update can replace the
working PyTorch.

## Settings, in plain words

| Setting | Meaning | Start with |
|---|---|---|
| Strength | How much the AI may redraw. 0.2 = a light polish, 0.6 = mostly new | 0.4 |
| Structure lock | A second model that holds outlines in place, so strength can go higher without things moving | on, 0.6 |
| Seed | The random start. Same picture + settings + seed = same result. Keep one seed for a set of pictures | 1 |
| Steps | How long it works on the picture | 24 |
| Guidance | How strictly the words are followed | 5 for SDXL |
