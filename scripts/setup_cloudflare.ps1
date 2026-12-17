# 第一次上線：在 repo 資料夾執行  powershell -ExecutionPolicy Bypass -File scripts\setup_cloudflare.ps1
# 會開瀏覽器請你登入 Cloudflare 一次，其餘自動完成。可重複執行，已建立的資源會略過。
$ErrorActionPreference = "Stop"
Set-Location (Split-Path -Parent $PSScriptRoot)

function New-Secret { -join ((48..57) + (97..122) | Get-Random -Count 48 | ForEach-Object { [char]$_ }) }

npm install
npx wrangler whoami 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) { npx wrangler login }

# D1
$toml = Get-Content wrangler.toml -Raw -Encoding UTF8
if ($toml -match "REPLACE_WITH_D1_DATABASE_ID") {
  $out = npx wrangler d1 create elh-music 2>&1 | Out-String
  if ($out -notmatch '"?database_id"?\s*[=:]\s*"([0-9a-f-]{36})"') {
    $out = npx wrangler d1 info elh-music 2>&1 | Out-String
    if ($out -notmatch '([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})') { throw "找不到 D1 database_id：`n$out" }
  }
  $id = $Matches[1]
  # 以 UTF-8（無 BOM）寫回，避免 Windows PowerShell 5 把中文註解寫成亂碼
  [IO.File]::WriteAllText((Resolve-Path wrangler.toml), ($toml -replace "REPLACE_WITH_D1_DATABASE_ID", $id), (New-Object Text.UTF8Encoding $false))
  Write-Host "D1 database_id = $id（已寫入 wrangler.toml，記得 commit）"
}
npx wrangler d1 migrations apply elh-music --remote

# R2（私有，不開 r2.dev）
npx wrangler r2 bucket create elh-music-private 2>$null

# Secrets
$adminFile = "scripts\.admin-token.txt"
if (-not (Test-Path $adminFile)) {
  New-Secret | npx wrangler secret put DOWNLOAD_SECRET
  $admin = New-Secret
  $admin | npx wrangler secret put ADMIN_TOKEN
  $admin | Set-Content $adminFile
  Write-Host "ADMIN_TOKEN 存在 $adminFile（不會被 commit，請另外保存）"
}

npx wrangler deploy
