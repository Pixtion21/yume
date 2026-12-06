@echo off
rem Starts the desktop app in dev mode (Vite + Tauri).
rem Adds Rust to PATH for terminals opened before Rust was installed, and uses
rem npm.cmd because PowerShell's script policy blocks npm.ps1 on this machine.
set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"
cd /d "%~dp0"
npm.cmd run dev
