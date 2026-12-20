@echo off
title YASH HQ - setup
cd /d "%~dp0"
echo.
echo   YASH HQ  -  Your world. One intelligent system.
echo   ------------------------------------------------
echo.
where node >nul 2>nul
if errorlevel 1 (
  echo   Node.js is not installed.
  echo   Install the LTS version from https://nodejs.org then run this file again.
  start https://nodejs.org/en/download
  pause
  exit /b 1
)
echo   [1/2] Installing components (first time takes a few minutes)...
call npm install --no-audit --no-fund
if errorlevel 1 ( echo   Install failed - see the messages above. & pause & exit /b 1 )
echo.
echo   [2/2] Building the Windows installer...
call npm run dist
if errorlevel 1 ( echo   Build failed - see the messages above. & pause & exit /b 1 )
echo.
echo   Done. Opening the installer...
for %%f in ("dist\YASH HQ Setup *.exe") do set "INST=%%f"
start "" "%INST%"
