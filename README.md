# ELH Music License API v4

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
| POST | `/webhooks/paddle` | Paddle 訂閱事件 |

驗證方式：`Authorization: Bearer elh_live_…`。資料庫只存 API Key 的 SHA-256 雜湊值。
曲目在 `publish_at` 之前不會出現在 API，所以可以提早上傳，時間到了自動上架。

條款草案：[docs/LICENSE-TERMS.md](docs/LICENSE-TERMS.md)

## 第一次部署

```bash
npm install
npx wrangler login
npx wrangler d1 create elh-music            # 把 database_id 貼到 wrangler.toml
npx wrangler r2 bucket create elh-music-private   # 不要開 r2.dev 公開網址
npm run db:migrate:remote
npx wrangler secret put DOWNLOAD_SECRET      # 隨機長字串
npx wrangler secret put PADDLE_WEBHOOK_SECRET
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

1. 在 [`schedule/year-plan.csv`](schedule/year-plan.csv) 填好一整年的規劃：每週一日期、主題、情境（Study / Meditation / Sleep…）、Mood、標籤、關鍵字、每週曲數。可以用 Excel 編輯，或從 Notion 匯出 CSV 覆蓋。
2. 把新做好的 WAV 丟進 `Takeout\inbox\`：
   - 直接放：自動排進下一個還缺曲子的週次
   - 放進 `inbox\2027-01-11\` 這種以週一日期命名的資料夾：指定週次
3. `scripts/weekly_publish.py` 會自動：編號（NM-RLX-258…）、量長度、分析 BPM 與調性（有裝 librosa 時）、做 25 秒試聽、套用該週主題分類、上傳到私有 R2、寫入 D1，並設定在那週週一 00:00（台灣時間）上架。
4. 用 Windows 工作排程器每週自動執行 [`scripts/run_weekly.ps1`](scripts/run_weekly.ps1)，紀錄在 `Takeout\logs\weekly_publish.log`。

```powershell
python scripts/weekly_publish.py --music-dir "C:/Users/myapp/Downloads/Takeout"           # 試跑，看會怎麼分類
python scripts/weekly_publish.py --music-dir "C:/Users/myapp/Downloads/Takeout" --apply   # 正式上傳
```

## 測試

```bash
npm test        # 用 wrangler dev --local 啟動，跑完整的訂閱 → 授權 → 下載流程
npm run typecheck
```
