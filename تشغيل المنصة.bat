@echo off
chcp 65001 >nul
title NEXA AI Server
cd /d "%~dp0"
where node >nul 2>nul
if %errorlevel% neq 0 (
  echo Node.js is required. Install it from https://nodejs.org then run this file again.
  pause
  exit /b 1
)
node start-server.js
pause
