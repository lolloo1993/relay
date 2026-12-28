@echo off
title Relay - keep this window open while you use the app
cd /d "%~dp0"
start "" http://localhost:8765/
python serve.py
pause
