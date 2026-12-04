@echo off
cd /d "%~dp0"
set OPEN_BROWSER=1
set PORT=5050
echo Starting Vegetable Commission CRM on http://127.0.0.1:5050 ...
node server.js
pause
