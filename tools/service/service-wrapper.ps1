# WinSW service wrapper for N-Body Studio
# Runs launcher in FOREGROUND so WinSW can manage the process lifetime.
# ASCII-only (Windows PowerShell 5.1 ANSI/UTF-8 issue).
$ErrorActionPreference = 'SilentlyContinue'
$Root = 'E:\hd system\nbody-studio'
$LogDir = Join-Path $Root 'logs'
if (-not (Test-Path $LogDir)) { New-Item -ItemType Directory -Path $LogDir -Force | Out-Null }
function W([string]$m) { Add-Content -Path (Join-Path $LogDir 'service-wrapper.log') -Value "[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] $m" }

# find node: PATH first, then newest WorkBuddy bundled
$node = (where.exe node 2>$null | Select-Object -First 1)
if (-not $node) {
  $verRoot = Join-Path $env:USERPROFILE '.workbuddy\binaries\node\versions'
  $ver = Get-ChildItem -Directory $verRoot | Where-Object { Test-Path (Join-Path $_.FullName 'node.exe') } | Sort-Object Name -Descending | Select-Object -First 1
  if ($ver) { $node = Join-Path $ver.FullName 'node.exe' }
}
if (-not $node) { W 'node.exe not found'; exit 1 }

$env:AUTOSTART = '1'
W "service start: node=$node"
Set-Location $Root
try {
  & $node 'tools/launcher.mjs'
  W 'launcher exited'
} catch {
  W "launcher error: $_"
}
