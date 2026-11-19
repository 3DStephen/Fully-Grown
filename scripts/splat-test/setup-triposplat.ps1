# Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
# One-tree splat test: installs TripoSplat (single image -> Gaussian splat) and opens its local web page.
# See README.md in this folder. NOT TESTED on Windows by the author: if a step fails, send the red text back.
#
# Run from PowerShell:
#   powershell -ExecutionPolicy Bypass -File "D:\Vibe Coding\FullyGrown\scripts\splat-test\setup-triposplat.ps1"
# Run it again any time to start the page; finished steps are skipped.
#
# What it does, all inside $InstallDir (nothing in the project folder is touched):
#   1. checks for git, Python 3.10+ and an NVIDIA GPU
#   2. downloads the TripoSplat code (github.com/VAST-AI-Research/TripoSplat, MIT license)
#   3. makes a private Python environment and installs PyTorch + a few small packages (~3 GB)
#   4. downloads the model weights from Hugging Face (~4 GB)
#   5. starts the page; open the http://127.0.0.1:... address it prints
param(
  [string]$InstallDir = "D:\Vibe Coding\SplatTest",
  # PyTorch build for your GPU driver. cu124 suits current NVIDIA drivers; if step 3 ends with "CUDA not available",
  # try cu121 or cu126 (the list is at https://pytorch.org/get-started/locally/).
  [string]$Cuda = "cu124"
)
$ErrorActionPreference = "Stop"
function Step($n, $text) { Write-Host "`n[$n/5] $text" -ForegroundColor Cyan }
function Need($cmd, $hint) { if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) { throw "$cmd was not found. $hint" } }
function Run { & $args[0] $args[1..($args.Length - 1)]; if ($LASTEXITCODE -ne 0) { throw "Command failed: $args" } }

Step 1 "Checking git, Python and the GPU"
Need git "Install it from https://git-scm.com/download/win and run this script again."
Need python "Install Python 3.11 from https://www.python.org/downloads/ (tick 'Add python.exe to PATH') and run this script again."
Need nvidia-smi "No NVIDIA driver found. This test needs an NVIDIA GPU with about 8-10 GB of free memory."
$ver = (& python -c "import sys; print(sys.version_info.major * 100 + sys.version_info.minor)")
if ([int]$ver -lt 310) { throw "Python 3.10 or newer is needed (found $(& python --version))." }
& nvidia-smi --query-gpu=name,memory.total --format=csv,noheader

Step 2 "Getting the TripoSplat code"
New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
$repo = Join-Path $InstallDir "TripoSplat"
if (-not (Test-Path (Join-Path $repo ".git"))) { Run git clone --depth 1 https://github.com/VAST-AI-Research/TripoSplat $repo } else { Write-Host "Already there." }
Set-Location $repo

Step 3 "Python environment and packages (first time: several minutes)"
$py = Join-Path $repo ".venv\Scripts\python.exe"
if (-not (Test-Path $py)) { Run python -m venv .venv }
Run $py -m pip install --quiet --upgrade pip
Run $py -m pip install --quiet torch torchvision --index-url "https://download.pytorch.org/whl/$Cuda"
Run $py -m pip install --quiet numpy safetensors pillow tqdm gradio huggingface_hub
$gpu = (& $py -c "import torch; print(torch.cuda.is_available())")
if ($gpu -ne "True") { throw "PyTorch installed but cannot see the GPU (CUDA not available). Run again with another build, e.g.  -Cuda cu121" }
Write-Host "PyTorch sees the GPU."

Step 4 "Model weights (about 4 GB, first time only)"
if (-not (Test-Path (Join-Path $repo "ckpts")) -or -not (Get-ChildItem (Join-Path $repo "ckpts") -Recurse -File | Select-Object -First 1)) {
  Run $py -c "from huggingface_hub import snapshot_download; snapshot_download(repo_id='VAST-AI/TripoSplat', local_dir='ckpts/')"
} else { Write-Host "Already downloaded." }

Step 5 "Starting the page. Open the http://127.0.0.1 address printed below. Close this window to stop it."
Run $py run_gradio.py
