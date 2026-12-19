import { Env } from "./util";
import { legalFooter } from "./legal";

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export type Lang = "en" | "zh";

/**
 * Pick the page language: explicit ?lang= wins, otherwise the browser's Accept-Language.
 * Anything that is not Chinese (including crawlers and AI agents that send no language) gets English.
 */
export function pickLang(request: Request, url: URL): Lang {
  const q = url.searchParams.get("lang")?.toLowerCase();
  if (q) return q.startsWith("zh") ? "zh" : "en";
  const al = request.headers.get("accept-language")?.toLowerCase() ?? "";
  const first = al.split(",")[0]?.trim() ?? "";
  return first.startsWith("zh") ? "zh" : "en";
}

/** Price label in the page language (PRICE_LABEL in wrangler.toml may be written in Chinese). */
export function priceLabel(env: Env, lang: Lang): string {
  const raw = env.PRICE_LABEL || "USD 12 / year";
  return lang === "en" ? raw.replace(/年/g, "year") : raw.replace(/\byear\b/gi, "年");
}

const TEXT = {
  en: {
    htmlLang: "en",
    title: (b: string) => `${b} Music License — Unlimited royalty-free music subscription & API`,
    description: (b: string, p: string) =>
      `${b}: original royalty-free piano, ambient, study, sleep and meditation music. ${p} for unlimited commercial licenses, weekly new tracks, and a JSON API for developers and AI agents.`,
    h1: (b: string) => `${b} Original Instrumental Music — Unlimited Licensing`,
    lead: (n: number) =>
      `${n} piano and ambient instrumental tracks for study, sleep, meditation, focus and relaxation. License as many as you like while subscribed; new tracks every week.`,
    planNote: "One plan · includes all future weekly releases",
    bullets: [
      "Unlimited licenses for every track: YouTube videos, podcasts, live streams, apps, games, ads",
      "Works published while subscribed stay licensed forever, even after you cancel",
      "Every license gets an ID and a public verification page",
      "REST API: search by context, mood, BPM and key, get WAV download links",
    ],
    subscribe: "Subscribe & pay",
    createAccount: "Create account",
    legal: `Payments are handled by Paddle (Merchant of Record), taxes included. By subscribing you agree to the <a href="/terms">Terms of Service</a>. Full refund within 14 days (<a href="/refund">Refund Policy</a>).`,
    keyTitle: "Your API key (shown only once, save it now):",
    howTo: "Quick start",
    forDevs: `<strong>For developers and AI agents:</strong> <a href="/openapi.json">OpenAPI 3.1 spec</a> · <a href="/llms.txt">llms.txt</a> · <a href="https://github.com/myappleknight/luna-music-api#readme">GitHub</a>. The catalog endpoints are public; licensing needs an API key with an active subscription.`,
    footnote:
      "Tracks are made with a paid Suno plan and are cleared for commercial use. You may not resell the tracks on their own, register them with Content ID, or use them to train AI.",
    switchTo: `<a href="?lang=zh">繁體中文</a>`,
    js: {
      emailTaken: "This email already has an account. Contact us to reset your API key.",
      signupFailed: "Could not create the account.",
      paid: "Payment complete! Activation usually takes under a minute. Check that GET /v1/me returns can_license: true.",
      payPopup: "Complete the payment in the checkout window. Your account activates automatically.",
      soon: "Online payment is coming soon.",
      manualForm: 'To get activated now, <a href="{url}" target="_blank" rel="noopener">fill in this form</a> and we will activate you manually.',
      manualPlain: "To get activated now, contact us and we will activate you manually.",
    },
  },
  zh: {
    htmlLang: "zh-Hant",
    title: (b: string) => `${b} Music License — 授權吃到飽`,
    description: (b: string, p: string) => `${b} 原創純音樂授權訂閱：${p}，曲庫無限授權、每週更新。`,
    h1: (b: string) => `${b} 原創純音樂・授權吃到飽`,
    lead: (n: number) => `${n} 首鋼琴與氛圍純音樂，訂閱期間可無限取得商用授權，每週依年度主題更新新曲。`,
    planNote: "單一方案・含之後每週新曲",
    bullets: [
      "全部曲目無限授權：影片、Podcast、直播、App、遊戲、廣告",
      "訂閱期間發布的作品永久有效，退訂後也不用下架",
      "每次授權都有授權編號與可公開查驗的授權證明",
      "API 存取：依情境、Mood、BPM、調性搜尋，取得 WAV 下載連結",
    ],
    subscribe: "訂閱並付款",
    createAccount: "建立帳號",
    legal: `付款由 Paddle 處理，含各國稅金。訂閱即表示同意<a href="/terms">服務條款</a>，14 天內可<a href="/refund">全額退款</a>。`,
    keyTitle: "你的 API Key（只顯示這一次，請立即保存）：",
    howTo: "怎麼使用",
    forDevs: `<strong>給開發者與 AI 代理人：</strong><a href="/openapi.json">OpenAPI 規格</a> · <a href="/llms.txt">llms.txt</a> · <a href="https://github.com/myappleknight/luna-music-api#readme">GitHub 文件</a>。曲目查詢免金鑰，取得授權需要有效訂閱的 API Key。`,
    footnote: "曲目以 Suno 付費方案創作並可商用，禁止單獨轉售、登記 Content ID 及用於訓練 AI。",
    switchTo: `<a href="?lang=en">English</a>`,
    js: {
      emailTaken: "這個 email 已經註冊過了。需要重設 API Key 請聯絡我們。",
      signupFailed: "建立帳號失敗",
      paid: "付款完成！開通通常在一分鐘內完成，可用 GET /v1/me 確認 can_license 為 true。",
      payPopup: "請在跳出的視窗完成付款，付款後自動開通。",
      soon: "線上付款即將開放。",
      manualForm: '想先開通請<a href="{url}" target="_blank" rel="noopener">填寫這份表單</a>，我們會手動開通。',
      manualPlain: "想先開通請聯絡我們，我們會手動開通。",
    },
  },
} as const;

/** Public subscription page: sign up with email → get API key → pay with Paddle (or ask for manual activation). */
export function subscribePage(env: Env, stats: { tracks: number }, lang: Lang = "zh", origin = ""): string {
  const t = TEXT[lang];
  const paddleReady = Boolean(env.PADDLE_CLIENT_TOKEN && env.PADDLE_PRICE_ID);
  const config = JSON.stringify({
    token: env.PADDLE_CLIENT_TOKEN ?? "",
    priceId: env.PADDLE_PRICE_ID ?? "",
    sandbox: env.PADDLE_ENV === "sandbox",
    contactUrl: env.CONTACT_URL ?? "",
    t: t.js,
  }).replace(/</g, "\\u003c");
  const price = esc(priceLabel(env, lang));
  const brand = esc(env.BRAND);
  const self = `${origin}/subscribe`;
  const jsonLd = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "WebAPI",
    name: `${env.BRAND} Music License API`,
    description: TEXT.en.description(env.BRAND, priceLabel(env, "en")),
    url: self,
    documentation: `${origin}/openapi.json`,
    termsOfService: `${origin}/terms`,
    provider: { "@type": "Organization", name: env.BRAND },
    offers: { "@type": "Offer", price: "12.00", priceCurrency: "USD", url: self, description: "Annual subscription, unlimited licenses" },
  }).replace(/</g, "\\u003c");

  return `<!DOCTYPE html>
<html lang="${t.htmlLang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(t.title(env.BRAND))}</title>
<meta name="description" content="${esc(t.description(env.BRAND, priceLabel(env, lang)))}">
<link rel="canonical" href="${self}?lang=${lang}">
<link rel="alternate" hreflang="en" href="${self}?lang=en">
<link rel="alternate" hreflang="zh-Hant" href="${self}?lang=zh">
<link rel="alternate" hreflang="x-default" href="${self}">
<link rel="alternate" type="application/vnd.oai.openapi+json" href="/openapi.json" title="OpenAPI">
<link rel="alternate" type="text/plain" href="/llms.txt" title="llms.txt">
<meta property="og:title" content="${esc(t.title(env.BRAND))}">
<meta property="og:description" content="${esc(t.description(env.BRAND, priceLabel(env, lang)))}">
<meta property="og:type" content="website">
<script type="application/ld+json">${jsonLd}</script>
<style>
:root{--fg:#1d1d1f;--muted:#6e6e73;--line:#d2d2d7;--accent:#2f6f5e;--bg:#fbfbf8}
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,"Noto Sans TC",sans-serif;color:var(--fg);background:var(--bg);line-height:1.65}
main{max-width:760px;margin:0 auto;padding:32px 20px 64px}
.lang{text-align:right;font-size:14px;margin:0 0 16px}a{color:var(--accent)}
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
<p class="lang">${t.switchTo}</p>
<h1>${esc(t.h1(env.BRAND))}</h1>
<p class="lead">${esc(t.lead(stats.tracks))}</p>

<div class="card">
  <div class="price">${price} <small>${t.planNote}</small></div>
  <ul class="check">
    ${t.bullets.map((b) => `<li>${esc(b)}</li>`).join("\n    ")}
  </ul>

  <form id="signup">
    <label for="email">Email</label>
    <input id="email" type="email" required autocomplete="email" placeholder="you@example.com">
    <button id="go" type="submit">${paddleReady ? t.subscribe : t.createAccount}</button>
    <p class="note">${t.legal}</p>
    <p id="msg" class="note err" hidden></p>
  </form>

  <div id="done" hidden>
    <p><strong>${t.keyTitle}</strong></p>
    <div id="key" class="key"></div>
    <p id="pay-note" class="note"></p>
  </div>
</div>

<h2>${t.howTo}</h2>
<pre>curl "${"${location}"}v1/tracks?context=sleep&amp;bpm_max=70"
curl -X POST -H "Authorization: Bearer elh_live_…" \\
     -H "content-type: application/json" -d '{"project":"My vlog"}' \\
     "${"${location}"}v1/tracks/NM-RLX-001/license"</pre>
<p class="note">${t.forDevs}</p>
<p class="note">${esc(t.footnote)}</p>
${legalFooter(env)}
</main>
<script>
const CFG = ${config};
const T = CFG.t;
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
        if (e.name === "checkout.completed") $("pay-note").textContent = T.paid;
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
    if (!res.ok) throw new Error(data.error?.code === "email_taken" ? T.emailTaken : (data.error?.message || T.signupFailed));
    $("signup").hidden = true; $("done").hidden = false; $("key").textContent = data.api_key;
    const P = await loadPaddle().catch(() => null);
    if (P) {
      $("pay-note").textContent = T.payPopup;
      P.Checkout.open({ items: [{ priceId: CFG.priceId, quantity: 1 }], customer: { email }, customData: { account_id: data.account.id } });
    } else {
      $("pay-note").innerHTML = T.soon + (CFG.contactUrl ? T.manualForm.replace("{url}", CFG.contactUrl) : T.manualPlain);
    }
  } catch (e) {
    $("msg").textContent = e.message; $("msg").hidden = false; $("go").disabled = false;
  }
});
</script></body></html>`;
}
