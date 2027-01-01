# Sync static asset cache-busting query (?v=<version>) from config/balance.json
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$balancePath = Join-Path $root 'config\balance.json'
$balance = Get-Content -Raw -Encoding UTF8 $balancePath | ConvertFrom-Json
$ver = $balance.meta.version
if (-not $ver) { throw "meta.version not found in config/balance.json" }

function Sync-FileVersion {
  param([string]$FilePath, [string]$Version)
  $text = Get-Content -Raw -Encoding UTF8 $FilePath
  $updated = $text
  # Update styles/main.css, src/*.js, config/balance.json, data/license_quiz.json references
  $updated = [regex]::Replace($updated, '(\./(?:styles/main\.css|src/[a-zA-Z0-9_-]+\.js|config/balance\.json|data/license_quiz\.json))(?:\?v=[0-9A-Za-z._-]+)?', "`$1?v=$Version")
  $updated = [regex]::Replace($updated, '(from\s+[''"]\./[a-zA-Z0-9_-]+\.js)(?:\?v=[0-9A-Za-z._-]+)?([''"])', "`$1?v=$Version`$2")
  if ($updated -ne $text) {
    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($FilePath, $updated, $utf8NoBom)
    Write-Output "Updated $FilePath -> ?v=$Version"
  }
}

Sync-FileVersion (Join-Path $root 'index.html') $ver
Get-ChildItem (Join-Path $root 'src\*.js') | ForEach-Object {
  Sync-FileVersion $_.FullName $ver
}
Write-Output "Cache-busting version sync complete: v$ver"
