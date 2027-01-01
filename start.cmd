@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Please install Node.js 24 or newer from https://nodejs.org/ and try again.
  pause
  exit /b 1
)
call npm.cmd run quickstart -- --open
if errorlevel 1 (
  pause
  exit /b 1
)
