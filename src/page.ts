import { Env } from "./util";
import { legalFooter } from "./legal";

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Public subscription page: sign up with email → get API key → pay with Paddle (or ask for manual activation). */
export function subscribePage(env: Env, stats: { tracks: number }): string {
  const paddleReady = Boolean(env.PADDLE_CLIENT_TOKEN && env.PADDLE_PRICE_ID);
  const config = JSON.stringify({
    token: env.PADDLE_CLIENT_TOKEN ?? "",
    priceId: env.PADDLE_PRICE_ID ?? "",
    sandbox: env.PADDLE_ENV === "sandbox",
    contactUrl: env.CONTACT_URL ?? "",
  }).replace(/</g, "\\u003c");
  const price = esc(env.PRICE_LABEL || "USD 12 / year");
  const brand = esc(env.BRAND);

  return `<!DOCTYPE html>
<html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${brand} Music License — 授權吃到飽</title>
<meta name="description" content="${brand} 原創純音樂授權訂閱：${price}，曲庫無限授權、每週更新。">
<style>
:root{--fg:#1d1d1f;--muted:#6e6e73;--line:#d2d2d7;--accent:#2f6f5e;--bg:#fbfbf8}
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,"Noto Sans TC",sans-serif;color:var(--fg);background:var(--bg);line-height:1.65}
main{max-width:760px;margin:0 auto;padding:48px 20px 64px}
h1{font-size:34px;line-height:1.2;margin:0 0 8px}h2{font-size:20px;margin:40px 0 12px}
.lead{color:var(--muted);font-size:17px;margin:0 0 28px}
.card{background:#fff;border:1px solid var(--line);border-radius:14px;padding:24px}
.price{font-size:28px;font-weight:700}.price small{font-size:15px;color:var(--muted);font-weight:400}
ul.check{padding-left:20px;margin:12px 0 20px}ul.check li{margin:4px 0}
label{display:block;font-size:14px;color:var(--muted);margin-bottom:6px}
input{width:100%;font:inherit;padding:12px 14px;border:1px solid var(--line);border-radius:10px;background:#fff}
button{font:inherit;font-weight:600;padding:12px 20px;border:0;border-radius:10px;background:var(--accent);color:#fff;cursor:pointer;margin-top:12px}
button:disabled{opacity:.5;cursor:default}
.note{font-size:14px;color:var(--muted)}.err{color:#b3261e}
.key{font-family:ui-monospace,Menlo,monospace;background:#f2f2ee;border-radius:8px;padding:10px 12px;word-break:break-all;margin:8px 0}
code{font-family:ui-monospace,Menlo,monospace;font-size:14px;background:#f2f2ee;border-radius:6px;padding:1px 5px}
pre{background:#1d1d1f;color:#f5f5f7;border-radius:10px;padding:14px;overflow:auto;font-size:13px}
[hidden]{display:none!important}
</style></head><body><main>
<h1>${brand} 原創純音樂・授權吃到飽</h1>
<p class="lead">${stats.tracks} 首鋼琴與氛圍純音樂，訂閱期間可無限取得商用授權，每週依年度主題更新新曲。</p>

<div class="card">
  <div class="price">${price} <small>單一方案・含之後每週新曲</small></div>
  <ul class="check">
    <li>全部曲目無限授權：影片、Podcast、直播、App、遊戲、廣告</li>
    <li>訂閱期間發布的作品永久有效，退訂後也不用下架</li>
    <li>每次授權都有授權編號與可公開查驗的授權證明</li>
    <li>API 存取：依情境、Mood、BPM、調性搜尋，取得 WAV 下載連結</li>
  </ul>

  <form id="signup">
    <label for="email">Email</label>
    <input id="email" type="email" required autocomplete="email" placeholder="you@example.com">
    <button id="go" type="submit">${paddleReady ? "訂閱並付款" : "建立帳號"}</button>
    <p class="note">付款由 Paddle 處理，含各國稅金。訂閱即表示同意<a href="/terms">服務條款</a>，14 天內可<a href="/refund">全額退款</a>。</p>
    <p id="msg" class="note err" hidden></p>
  </form>

  <div id="done" hidden>
    <p><strong>你的 API Key（只顯示這一次，請立即保存）：</strong></p>
    <div id="key" class="key"></div>
    <p id="pay-note" class="note"></p>
  </div>
</div>

<h2>怎麼使用</h2>
<pre>curl "${"${location}"}v1/tracks?context=sleep&amp;bpm_max=70"
curl -X POST -H "Authorization: Bearer elh_live_…" \\
     -H "content-type: application/json" -d '{"project":"My vlog"}' \\
     "${"${location}"}v1/tracks/NM-RLX-001/license"</pre>
<p class="note">完整 API 說明與授權條款：<a href="https://github.com/myappleknight/luna-music-api#readme">文件</a>。曲目以 Suno 付費方案創作並可商用，禁止單獨轉售、登記 Content ID 及用於訓練 AI。</p>
${legalFooter(env)}
</main>
<script>
const CFG = ${config};
const $ = (id) => document.getElementById(id);
document.querySelectorAll("pre").forEach((p) => (p.textContent = p.textContent.replaceAll("\${location}", location.origin + "/")));
let paddleLoaded = null;
function loadPaddle() {
  if (!CFG.token || !CFG.priceId) return Promise.resolve(null);
  paddleLoaded ??= new Promise((ok, fail) => {
    const s = document.createElement("script");
    s.src = "https://cdn.paddle.com/paddle/v2/paddle.js";
    s.onload = () => {
      if (CFG.sandbox) Paddle.Environment.set("sandbox");
      Paddle.Initialize({ token: CFG.token, eventCallback: (e) => {
        if (e.name === "checkout.completed") $("pay-note").textContent = "付款完成！開通通常在一分鐘內完成，可用 GET /v1/me 確認 can_license 為 true。";
      }});
      ok(Paddle);
    };
    s.onerror = fail;
    document.head.appendChild(s);
  });
  return paddleLoaded;
}
loadPaddle().catch(() => {});
$("signup").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const email = $("email").value.trim();
  $("go").disabled = true; $("msg").hidden = true;
  try {
    const res = await fetch("/v1/accounts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email }) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error?.code === "email_taken" ? "這個 email 已經註冊過了。需要重設 API Key 請聯絡我們。" : (data.error?.message || "建立帳號失敗"));
    $("signup").hidden = true; $("done").hidden = false; $("key").textContent = data.api_key;
    const P = await loadPaddle().catch(() => null);
    if (P) {
      $("pay-note").textContent = "請在跳出的視窗完成付款，付款後自動開通。";
      P.Checkout.open({ items: [{ priceId: CFG.priceId, quantity: 1 }], customer: { email }, customData: { account_id: data.account.id } });
    } else {
      $("pay-note").innerHTML = "線上付款即將開放。" + (CFG.contactUrl ? '想先開通請<a href="' + CFG.contactUrl + '" target="_blank" rel="noopener">填寫這份表單</a>，我們會手動開通。' : "想先開通請聯絡我們，我們會手動開通。");
    }
  } catch (e) {
    $("msg").textContent = e.message; $("msg").hidden = false; $("go").disabled = false;
  }
});
</script></body></html>`;
}
