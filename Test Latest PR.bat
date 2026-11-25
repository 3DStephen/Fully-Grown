@echo off
rem Double-click to try the newest pull request (PR) of Fully Grown.
rem It switches this folder to the most recently updated open PR, installs
rem packages if that PR changed them, starts the app and opens your browser.
rem It never throws away your edits: if you have unsaved changes it stops.
rem To go back to the normal version afterwards, run:  git checkout main
title Fully Grown - latest PR
cd /d "%~dp0"

where git >nul 2>nul
if errorlevel 1 (
  echo Git was not found. Install it from https://git-scm.com/download/win and try again.
  goto :fail
)

where gh >nul 2>nul
if errorlevel 1 (
  echo The GitHub CLI ^(gh^) was not found. It is what downloads pull requests.
  echo   1. Install it from https://cli.github.com
  echo   2. Open a new Command Prompt and run:  gh auth login
  echo   3. Double-click this file again.
  goto :fail
)

gh auth status >nul 2>nul
if errorlevel 1 (
  echo The GitHub CLI is not signed in. Open a Command Prompt, run:  gh auth login
  echo then double-click this file again.
  goto :fail
)

where npm >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found. Install it from https://nodejs.org and try again.
  goto :fail
)

rem Safety check: stop if any tracked file has changes that are not committed.
rem (New files you added yourself are left alone and do not block this.)
git status --porcelain --untracked-files=no | findstr . >nul
if not errorlevel 1 (
  echo.
  echo STOPPED: this folder has changes that are not committed yet:
  echo.
  git status --short --untracked-files=no
  echo.
  echo Switching to a PR could mix those changes in or fail, so nothing was changed.
  echo Options:
  echo   - Keep them for later:   git stash        ^(bring back with: git stash pop^)
  echo   - Throw them away:       git checkout -- .
  echo   - Or ask Claude to look at them first.
  goto :fail
)

rem Find the most recently updated open PR.
set "PR="
for /f "delims=" %%i in ('gh pr list --state open --search "sort:updated-desc" --limit 1 --json number --jq ".[0].number"') do set "PR=%%i"
if "%PR%"=="" (
  echo There are no open pull requests right now ^(or GitHub could not be reached^).
  echo Use "Start Fully Grown.bat" to run the current version.
  goto :fail
)

echo Newest open pull request:
gh pr list --state open --search "sort:updated-desc" --limit 1
echo.

rem Remember the package files before switching, to know if npm install is needed.
set "OLD_PKG="
set "OLD_LOCK="
for /f "delims=" %%i in ('git rev-parse HEAD:package.json 2^>nul') do set "OLD_PKG=%%i"
for /f "delims=" %%i in ('git rev-parse HEAD:package-lock.json 2^>nul') do set "OLD_LOCK=%%i"

echo Downloading and switching to PR #%PR%...
gh pr checkout %PR%
if errorlevel 1 (
  echo.
  echo Could not switch to PR #%PR%. Nothing was discarded. See the message above,
  echo or ask Claude for help with it.
  goto :fail
)

set "NEW_PKG="
set "NEW_LOCK="
for /f "delims=" %%i in ('git rev-parse HEAD:package.json 2^>nul') do set "NEW_PKG=%%i"
for /f "delims=" %%i in ('git rev-parse HEAD:package-lock.json 2^>nul') do set "NEW_LOCK=%%i"

set "NEED_INSTALL="
if not exist node_modules set "NEED_INSTALL=1"
if not "%OLD_PKG%"=="%NEW_PKG%" set "NEED_INSTALL=1"
if not "%OLD_LOCK%"=="%NEW_LOCK%" set "NEED_INSTALL=1"

if defined NEED_INSTALL (
  echo.
  echo Packages changed: installing, this can take a minute...
  call npm install
  if errorlevel 1 goto :fail
) else (
  echo Packages unchanged: skipping npm install.
)

echo.
echo Starting PR #%PR%. Close this window ^(or press Ctrl+C^) to stop the server.
echo To go back to the normal version later:  git checkout main
echo.
rem --open: Vite opens the app in your default browser once the server is ready.
call npm run dev -- --open
pause
exit /b 0

:fail
echo.
pause
exit /b 1
