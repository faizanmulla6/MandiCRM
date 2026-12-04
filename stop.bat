@echo off
echo Stopping Vegetable Commission CRM (node server.js on port 5050)...
for /f "tokens=5" %%a in ('netstat -aon ^| findstr :5050 ^| findstr LISTENING') do (
    taskkill /F /PID %%a >nul 2>&1
)
echo Stopped.
pause
