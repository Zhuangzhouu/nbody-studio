# N-Body Studio autostart (PowerShell)
# Find node -> skip if 4777 listening -> start launcher with AUTOSTART=1
# ASCII-only to avoid Windows PowerShell 5.1 ANSI/UTF-8 parsing issues.
$ErrorActionPreference = 'SilentlyContinue'
$Root = 'E:\hd system\nbody-studio'
$LogDir = Join-Path $Root 'logs'
$Log = Join-Path $LogDir 'autostart.log'
if (-not (Test-Path $LogDir)) { New-Item -ItemType Directory -Path $LogDir -Force | Out-Null }
function W([string]$m) { Add-Content -Path $Log -Value "[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] $m" }

# 1) node from PATH
$node = (where.exe node 2>$null | Select-Object -First 1)
# 2) fallback: newest WorkBuddy bundled node
if (-not $node) {
  $verRoot = Join-Path $env:USERPROFILE '.workbuddy\binaries\node\versions'
  $ver = Get-ChildItem -Directory $verRoot | Where-Object { Test-Path (Join-Path $_.FullName 'node.exe') } | Sort-Object Name -Descending | Select-Object -First 1
  if ($ver) { $node = Join-Path $ver.FullName 'node.exe' }
}
if (-not $node) { W 'node.exe not found'; exit 1 }

# avoid duplicate start
if (Get-NetTCPConnection -LocalPort 4777 -State Listen -ErrorAction SilentlyContinue) { W 'launcher already running, skip'; exit 0 }

$env:AUTOSTART = '1'
try {
  $p = Start-Process -FilePath $node -ArgumentList 'tools/launcher.mjs' -WorkingDirectory $Root -WindowStyle Hidden -PassThru -ErrorAction Stop
  W "started launcher pid=$($p.Id) (AUTOSTART=1, dev/collab/auth)"
} catch {
  W "start failed: $_"
}
