# 每週自動：更新程式 → 套用資料庫變更 → 部署 → 上架 inbox 新曲。
# 用「工作排程器」每週執行一次，例如：
#   schtasks /Create /TN "ELH weekly publish" /SC WEEKLY /D SUN /ST 21:00 `
#     /TR "powershell -ExecutionPolicy Bypass -File C:\Users\myapp\elh-music-api\scripts\run_weekly.ps1"
param(
  [string]$MusicDir = "C:\Users\myapp\Downloads\Takeout"
)
$ErrorActionPreference = "Continue"
$repo = Split-Path -Parent $PSScriptRoot
Set-Location $repo
$log = Join-Path $MusicDir "logs\weekly_publish.log"
New-Item -ItemType Directory -Force -Path (Split-Path $log) | Out-Null
"==== $(Get-Date -Format s)" | Add-Content $log

# 1. 取得 GitHub main 上已合併的最新版本（只快轉；本機有未提交修改時略過，不會覆蓋）
$before = git rev-parse HEAD
if (-not (git status --porcelain)) {
  git fetch origin main *>> $log
  git checkout main *>> $log
  git merge --ff-only origin/main *>> $log
} else {
  "本機有未提交的修改，略過程式更新" | Add-Content $log
}
$after = git rev-parse HEAD
if ($before -ne $after) {
  "程式已更新 $before -> $after，部署中" | Add-Content $log
  npm ci *>> $log
  npx wrangler d1 migrations apply elh-music --remote *>> $log
  npx wrangler deploy *>> $log
}

# 2. 上架 inbox 新曲
python scripts\weekly_publish.py --music-dir $MusicDir --apply *>> $log
"全部完成" | Add-Content $log
