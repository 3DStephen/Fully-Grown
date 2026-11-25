@echo off
rem Double-click to start Fully Grown. Opens the app in your browser.
rem Close this window (or press Ctrl+C) to stop the server.
title Fully Grown
cd /d "%~dp0"

where npm >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found. Install it from https://nodejs.org and try again.
  pause
  exit /b 1
)

if not exist node_modules (
  echo First run: installing packages, this takes a minute...
  call npm install
  if errorlevel 1 ( pause & exit /b 1 )
)

rem --open: Vite opens the app in your default browser once the server is ready.
call npm run dev -- --open
pause
