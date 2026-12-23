@echo off
title Workshop
cd /d "%~dp0.."
where node >nul 2>nul
if errorlevel 1 (
  echo Workshop needs Node.js. Install version 22 from https://nodejs.org and try again.
  pause
  exit /b 1
)
if not exist "node_modules\@fontsource\anton" (
  echo Getting things ready. This only happens the first time.
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo That didn't work. Check your internet and try again.
    pause
    exit /b 1
  )
)
node workshop\server.mjs
if errorlevel 1 pause
