@echo off
title AgentHive - http://localhost:3210
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js not found. Install Node.js 18+ from https://nodejs.org first.
  pause
  exit /b 1
)
echo ================================================
echo  AgentHive - http://localhost:3210
echo  Close this window to stop the server.
echo ================================================
timeout /t 1 >nul
start "" http://localhost:3210
node server/index.js
pause
