@echo off
cd /d "%~dp0"
echo Building Discord Layer (Rust release)...
cargo build --release
if errorlevel 1 (
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-shortcut.ps1"
start "" "%~dp0target\release\discord-layer.exe"
