@echo off
chcp 65001 >nul
REM Uninstall N-Body Studio Windows service. MUST run as Administrator.
setlocal EnableExtensions
set "SVC_DIR=%~dp0"
set "SVC_NAME=NBodyStudio"
set "WINSW_EXE=%SVC_DIR%NBodyStudio-Service.exe"

net session >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Administrator privileges required.
  pause
  exit /b 1
)

if not exist "%WINSW_EXE%" (
  echo [ERROR] WinSW exe not found: %WINSW_EXE%
  pause
  exit /b 1
)

echo [INFO] Stopping and removing service %SVC_NAME%...
"%WINSW_EXE%" stop
"%WINSW_EXE%" uninstall
sc query %SVC_NAME% >nul 2>&1
if errorlevel 1 (
  echo [INFO] Service removed.
) else (
  echo [WARN] Service still present. Remove manually: sc delete %SVC_NAME%
)
pause
