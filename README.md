# ELH Music License API v4

**English:** Royalty-free original instrumental music (piano, ambient, study, sleep, meditation) with an unlimited licensing subscription for USD 12 / year. Search the catalog for free, then issue commercial licenses with downloadable WAV files through a REST API.

- Sign up: https://elh-music-api.easylifehub.workers.dev/subscribe?lang=en
- OpenAPI 3.1 spec: https://elh-music-api.easylifehub.workers.dev/openapi.json
- Overview for LLM agents: https://elh-music-api.easylifehub.workers.dev/llms.txt
- Quick try: `curl "https://elh-music-api.easylifehub.workers.dev/v1/tracks?context=sleep&bpm_max=70"`

---

ELH 音樂授權訂閱服務的 API：訂閱期間可以無限取得授權（授權吃到飽），每週依年度主題表自動上架新曲。

- 執行環境：Cloudflare Workers + D1（資料庫）+ R2 私有 bucket（音檔）
- 金流：Paddle Billing webhook（帳號用 `customData.account_id` 對應）
- 舊版（Render + 綠界單曲購買）放在 [`legacy/`](legacy/) 供參考

## API

| 方法 | 路徑 | 說明 |
|---|---|---|
| GET | `/v1/tracks` | 搜尋曲目：`context`、`theme`、`mood`、`instrument`、`usage`、`tag`、`key`、`bpm_min/max`、`energy_min/max`、`length_min/max`、`since=YYYY-MM-DD`、`q`、`sort=newest`、`limit`、`offset` |
| GET | `/v1/tracks/{code}` | 單曲資料 |
| GET | `/v1/tracks/{code}/preview` | 25 秒試聽 MP3（公開） |
| GET | `/v1/facets` | 可用的情境、主題、調性與數量 |
| POST | `/v1/accounts` | `{"email"}` 建立帳號，回傳 API Key（只顯示一次） |
| GET / PATCH | `/v1/me` | 帳號狀態；PATCH 可設定 `youtube_channel_id` |
| POST | `/v1/me/rotate-key` | 換新的 API Key |
| POST | `/v1/tracks/{code}/license` | `{"project"}` 取得授權＋15 分鐘有效的下載連結（需要有效訂閱） |
| GET | `/v1/licenses` | 我的授權清單 |
| POST | `/v1/licenses/{id}/download` | 重新下載已授權的曲目 |
| GET | `/v1/licenses/{id}/verify` | 公開查驗授權（JSON） |
| GET | `/v1/licenses/{id}/certificate` | 可列印的授權證明（HTML） |
| GET | `/llms.txt`、`/openapi.json`、`/robots.txt`、`/sitemap.xml` | 給搜尋引擎與 AI 代理人的英文說明與 OpenAPI 規格 |
| POST | `/webhooks/paddle` | Paddle 訂閱事件 |
| POST | `/admin/accounts/{id 或 email}/status` | `{"status":"active","until":"2027-12-31"}` 手動開通（Paddle 核准前可用），需 `ADMIN_TOKEN` |

網頁 `/subscribe` 會依瀏覽器語言自動顯示中文或英文（`?lang=en` / `?lang=zh` 可強制切換）；沒有送語言的爬蟲與 AI 代理人看到英文版。

驗證方式：`Authorization: Bearer elh_live_…`。資料庫只存 API Key 的 SHA-256 雜湊值。
曲目在 `publish_at` 之前不會出現在 API，所以可以提早上傳，時間到了自動上架。

條款草案：[docs/LICENSE-TERMS.md](docs/LICENSE-TERMS.md)

## 第一次部署

Windows 一鍵版：`powershell -ExecutionPolicy Bypass -File scripts\setup_cloudflare.ps1`（登入 Cloudflare 一次，其餘自動完成）。手動步驟：

```bash
npm install
npx wrangler login
npx wrangler d1 create elh-music            # 把 database_id 貼到 wrangler.toml
npx wrangler r2 bucket create elh-music-private   # 不要開 r2.dev 公開網址
npm run db:migrate:remote
npx wrangler secret put DOWNLOAD_SECRET      # 隨機長字串
npx wrangler secret put PADDLE_WEBHOOK_SECRET
npx wrangler secret put ADMIN_TOKEN          # 手動開通帳號用
npm run deploy
```

搬移現有 257 首曲庫（在放音檔的電腦上執行）：

```bash
pip install -r scripts/requirements.txt
copy scripts\.env.example scripts\.env        # 填入新的 R2 API Token
python scripts/import_existing.py --music-dir "C:/Users/myapp/Downloads/Takeout"                     # 試跑
python scripts/import_existing.py --music-dir "C:/Users/myapp/Downloads/Takeout" --upload --apply    # 上傳並寫入 D1
```

確認新版正常後，再到 Cloudflare 後台刪除舊的公開 bucket（或至少關掉 r2.dev 網址）。

## 每週自動上架

1. [`schedule/year-plan.csv`](schedule/year-plan.csv) 是 2027 年 52 週的發行排程：每週一日期、主題、情境（Study / Lifestyle / Cinematic / Meditation / Game / Sleep）、Mood、樂器、用途、標籤、關鍵字、能量、每週曲數**上限**。可以用 Excel 編輯，或從 Notion 匯出 CSV 覆蓋。
2. 把新做好的 WAV 丟進 `Takeout\inbox\`：
   - 直接放：自動排進下一個還缺曲子的週次
   - 放進 `inbox\2027-01-11\` 這種以週一日期命名的資料夾：指定週次
3. `scripts/weekly_publish.py` 會自動：編號（NM-RLX-258…）、量長度、分析 BPM 與調性（有裝 librosa 時）、做 25 秒試聽、套用該週主題分類、上傳到私有 R2、寫入 D1，並設定在那週週一 00:00（台灣時間）上架。
   - 某週已達曲數上限時，直接放的檔案會順延到下一週；指定週次資料夾裡多出來的檔案會略過並提示。
   - `elh_catalog.csv` 會記下建議的 YouTube 發佈時間：同一個週一 20:00、20:30、21:00（依該週順序）。YouTube 上傳仍需手動或另外排程。
4. 用 Windows 工作排程器每週自動執行 [`scripts/run_weekly.ps1`](scripts/run_weekly.ps1)，紀錄在 `Takeout\logs\weekly_publish.log`。它也會先拉 GitHub 上已合併的新版本，有更新就自動套用資料庫變更並重新部署，所以合併 PR 後最晚當週日就會上線。

```powershell
python scripts/weekly_publish.py --music-dir "C:/Users/myapp/Downloads/Takeout"           # 試跑，看會怎麼分類
python scripts/weekly_publish.py --music-dir "C:/Users/myapp/Downloads/Takeout" --apply   # 正式上傳
```

## 測試

```bash
npm test        # 用 wrangler dev --local 啟動，跑完整的訂閱 → 授權 → 下載流程
npm run typecheck
```
