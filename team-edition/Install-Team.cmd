@echo off
setlocal DisableDelayedExpansion
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -File "%~dp0Install-Team.ps1"
set "code=%ERRORLEVEL%"
if not "%code%"=="0" echo Installation did not complete. See the message above or README.md.
pause
exit /b %code%
