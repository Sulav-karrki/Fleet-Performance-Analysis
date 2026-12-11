@echo off
cd /d "%~dp0"
echo Starting FleetPulse Scorecard Dashboard at http://localhost:8765/index.html
start "" "http://localhost:8765/index.html"
python server.py
pause
