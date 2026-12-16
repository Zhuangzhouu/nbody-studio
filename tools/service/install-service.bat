@echo off
chcp 65001 >nul
REM ============================================================
REM  Install N-Body Studio as a Windows service (WinSW wrapper)
REM  MUST run as Administrator.
REM  Usage: right-click -> Run as administrator
REM ============================================================
setlocal EnableExtensions
set "SVC_DIR=%~dp0"
set "SVC_NAME=NBodyStudio"
set "WINSW_EXE=%SVC_DIR%NBodyStudio-Service.exe"
set "WINSW_URL=https://github.com/winsw/winsw/releases/download/v2.12.0/WinSW-x64.exe"

REM 1) check admin
net session >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Administrator privileges required.
  echo Right-click this file -^> Run as administrator.
  pause
  exit /b 1
)

REM 2) download WinSW if missing
if not exist "%WINSW_EXE%" (
  echo [INFO] Downloading WinSW...
  powershell.exe -NoProfile -Command "Invoke-WebRequest -Uri '%WINSW_URL%' -OutFile '%WINSW_EXE%' -UseBasicParsing"
  if not exist "%WINSW_EXE%" (
    echo [ERROR] Download failed. Check network, or manually place WinSW-x64.exe as:
    echo   %WINSW_EXE%
    pause
    exit /b 1
  )
)

REM 3) stop + remove old service if present
sc query %SVC_NAME% >nul 2>&1
if not errorlevel 1 (
  echo [INFO] Removing existing service...
  "%WINSW_EXE%" stop
  "%WINSW_EXE%" uninstall
)

REM 4) install + start
echo [INFO] Installing service %SVC_NAME% ...
"%WINSW_EXE%" install "%SVC_DIR%NBodyStudio-Service.xml"
if errorlevel 1 (
  echo [ERROR] Install failed. See logs\service-* and Event Viewer.
  pause
  exit /b 1
)
echo [INFO] Starting service...
"%WINSW_EXE%" start
echo [INFO] Done. Check: sc query %SVC_NAME%
echo [INFO] Service URL: http://localhost:4777
pause
