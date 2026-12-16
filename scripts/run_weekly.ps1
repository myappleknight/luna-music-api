# 每週自動上架。用「工作排程器」每週執行一次，例如：
#   schtasks /Create /TN "ELH weekly publish" /SC WEEKLY /D FRI /ST 21:00 `
#     /TR "powershell -ExecutionPolicy Bypass -File C:\path\to\luna-music-api\scripts\run_weekly.ps1"
param(
  [string]$MusicDir = "C:\Users\myapp\Downloads\Takeout"
)
$ErrorActionPreference = "Stop"
$repo = Split-Path -Parent $PSScriptRoot
Set-Location $repo
$log = Join-Path $MusicDir "logs\weekly_publish.log"
New-Item -ItemType Directory -Force -Path (Split-Path $log) | Out-Null
"==== $(Get-Date -Format s)" | Add-Content $log
python scripts\weekly_publish.py --music-dir $MusicDir --apply *>> $log
