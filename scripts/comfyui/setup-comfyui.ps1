# Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
# Installs ComfyUI (the program that runs the AI pass on your graphics card) and the two starter models, then starts it.
# Run in PowerShell:
#   powershell -ExecutionPolicy Bypass -File "D:\Vibe Coding\FullyGrown\scripts\comfyui\setup-comfyui.ps1"
# Safe to run again: finished downloads are skipped, interrupted ones resume. Needs about 25 GB of disk.
param([string]$InstallDir = "D:\Vibe Coding\ComfyUI")
$ErrorActionPreference = "Stop"
function Step($n, $text) { Write-Host "`n[$n/4] $text" -ForegroundColor Cyan }
function Fetch($url, $out) {
  # curl.exe ships with Windows; -C - resumes a partial file, -L follows redirects
  & curl.exe -L -C - --fail --retry 3 -o $out $url
  if ($LASTEXITCODE -ne 0 -and $LASTEXITCODE -ne 33) { throw "Download failed: $url" }
}

New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
$root = Join-Path $InstallDir "ComfyUI_windows_portable"
$archive = Join-Path $InstallDir "ComfyUI_windows_portable_nvidia.7z"

Step 1 "ComfyUI itself (2 GB download; includes its own Python and a PyTorch that supports RTX 50-series cards)"
if (-not (Test-Path (Join-Path $root "run_nvidia_gpu.bat"))) {
  Fetch "https://github.com/Comfy-Org/ComfyUI/releases/latest/download/ComfyUI_windows_portable_nvidia.7z" $archive
  Write-Host "Unpacking..."
  $seven = @("C:\Program Files\7-Zip\7z.exe", "C:\Program Files (x86)\7-Zip\7z.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
  if ($seven) { & $seven x $archive "-o$InstallDir" -y | Out-Null } else { & tar.exe -xf $archive -C $InstallDir }
  if (-not (Test-Path (Join-Path $root "run_nvidia_gpu.bat"))) {
    throw "Could not unpack $archive. Install 7-Zip (https://www.7-zip.org), right-click the file, 7-Zip > Extract Here, then run this script again."
  }
} else { Write-Host "Already installed." }

Step 2 "Model: Stable Diffusion XL base (6.9 GB)"
$ckpt = Join-Path $root "ComfyUI\models\checkpoints\sd_xl_base_1.0.safetensors"
Fetch "https://huggingface.co/stabilityai/stable-diffusion-xl-base-1.0/resolve/main/sd_xl_base_1.0.safetensors" $ckpt

Step 3 "Structure lock: SDXL Canny ControlNet (2.5 GB)"
$cn = Join-Path $root "ComfyUI\models\controlnet\controlnet-canny-sdxl-1.0.fp16.safetensors"
Fetch "https://huggingface.co/diffusers/controlnet-canny-sdxl-1.0/resolve/main/diffusion_pytorch_model.fp16.safetensors" $cn

Step 4 "Starting ComfyUI. Leave this window open while you use the AI pass; close it to stop."
Write-Host "When it prints 'To see the GUI go to: http://127.0.0.1:8188', go back to the garden app and press 'Check again'."
Set-Location $root
& cmd.exe /c "run_nvidia_gpu.bat"
