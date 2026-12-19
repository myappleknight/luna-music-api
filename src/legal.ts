import { Env } from "./util";
import { priceLabel } from "./page";

/** Public legal pages required by Paddle website review: /terms, /privacy, /refund. Bilingual (EN + 繁中). */
const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export const LEGAL_PATHS = ["/terms", "/privacy", "/refund"] as const;

export function legalFooter(env: Env): string {
  const contact = env.CONTACT_URL ? ` · <a href="${esc(env.CONTACT_URL)}">Contact 聯絡我們</a>` : "";
  return `<footer style="margin-top:48px;padding-top:16px;border-top:1px solid #d2d2d7;font-size:14px;color:#6e6e73">
<a href="/terms">Terms of Service 服務條款</a> · <a href="/privacy">Privacy Policy 隱私權政策</a> · <a href="/refund">Refund Policy 退款政策</a>${contact}
</footer>`;
}

function shell(env: Env, title: string, body: string): string {
  const brand = esc(env.BRAND);
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} — ${brand} Music</title>
<style>
body{margin:0;font-family:system-ui,-apple-system,"Noto Sans TC",sans-serif;color:#1d1d1f;background:#fbfbf8;line-height:1.7}
main{max-width:760px;margin:0 auto;padding:48px 20px 64px}h1{font-size:30px;margin:0 0 4px}h2{font-size:19px;margin:32px 0 8px}
.muted{color:#6e6e73;font-size:14px}a{color:#2f6f5e}hr{border:0;border-top:1px solid #d2d2d7;margin:40px 0}
</style></head><body><main>
<p class="muted"><a href="/subscribe">← ${brand} Music License</a></p>
${body}
${legalFooter(env)}
</main></body></html>`;
}

export function legalPage(env: Env, path: string): string | null {
  const b = esc(env.BRAND);
  const price = esc(priceLabel(env, "en"));
  const priceZh = esc(priceLabel(env, "zh"));
  const contact = env.CONTACT_URL
    ? `<a href="${esc(env.CONTACT_URL)}">${esc(env.CONTACT_URL)}</a>`
    : "the contact link on our website";
  const updated = `<p class="muted">Last updated / 最後更新：2026-12-18 · Version ${esc(env.TERMS_VERSION)}</p>`;
  const paddle = `Our order process is conducted by our online reseller Paddle.com. Paddle.com is the Merchant of Record for all our orders. Paddle provides all customer service inquiries and handles returns.`;

  if (path === "/terms") {
    return shell(env, "Terms of Service", `<h1>Terms of Service</h1>${updated}
<h2>1. The service</h2>
<p>${b} Music ("${b}", "we") provides a subscription that lets you license our catalog of original instrumental music (piano, ambient, focus, sleep and meditation tracks) through our website and API. New tracks are added on a regular schedule during your subscription.</p>
<h2>2. Plan and billing</h2>
<p>There is one plan: ${price}, billed annually and renewed automatically until you cancel. ${paddle} Prices include or add applicable taxes as shown at checkout.</p>
<h2>3. License you receive</h2>
<ul>
<li>While your subscription is active you may license any track and use it in your own or your clients' works: videos, podcasts, live streams, apps, games, websites, advertising and background music in physical venues.</li>
<li>Each license is recorded with an ID (ELH-LIC-…) and a public verification page.</li>
<li>Works published while your subscription was active stay licensed forever, even after you cancel. After cancellation you may not use tracks in new works.</li>
<li>Attribution is not required ("Music by ${b}" is appreciated).</li>
</ul>
<h2>4. What you may not do</h2>
<ul>
<li>Resell, redistribute or upload the tracks on their own (for example to other music libraries, stock sites or streaming services).</li>
<li>Register the tracks with YouTube Content ID or any other fingerprinting system.</li>
<li>Use the tracks to train or fine-tune AI models.</li>
<li>Claim authorship of the tracks.</li>
</ul>
<h2>5. How the music is made</h2>
<p>Tracks are created by ${b} using a paid Suno plan, which permits commercial use. Copyright protection for AI-assisted works varies by country; the license is non-exclusive.</p>
<h2>6. Fair use and accounts</h2>
<p>To prevent bulk copying of the catalog, each account may issue up to 100 licenses per 24 hours. Keep your API key secret; you are responsible for use of your key. We may suspend accounts that breach these terms.</p>
<h2>7. Cancellation</h2>
<p>You can cancel at any time; access continues until the end of the paid period. See our <a href="/refund">Refund Policy</a>.</p>
<h2>8. Liability</h2>
<p>The service is provided "as is". To the extent permitted by law, our total liability is limited to the amount you paid in the 12 months before the claim.</p>
<h2>9. Contact</h2>
<p>Questions or copyright claims: ${contact}.</p>
<hr>
<h1>服務條款（中文摘要）</h1>
<p>${b} Music 提供原創純音樂的訂閱授權服務。方案為 ${priceZh}，每年自動續訂，可隨時取消。付款由我們的線上經銷商 Paddle.com 處理，Paddle 是所有訂單的登記商家（Merchant of Record）。</p>
<p>訂閱期間可無限取得授權，用於影片、Podcast、直播、App、遊戲、網站、廣告與實體空間背景音樂；訂閱期間已發布的作品永久有效。禁止單獨轉售或散布曲目、登記 Content ID、用於訓練 AI、宣稱為作者。每帳號每 24 小時最多 100 筆授權。如有疑問請透過 ${contact} 聯絡。若中英文版本有出入，以英文版為準。</p>`);
  }

  if (path === "/privacy") {
    return shell(env, "Privacy Policy", `<h1>Privacy Policy</h1>${updated}
<h2>What we collect</h2>
<ul>
<li><strong>Account data:</strong> your email address and optional name, used to create your account and API key.</li>
<li><strong>License records:</strong> the tracks you license, the project name you provide, and timestamps. Public verification pages show only a masked email.</li>
<li><strong>Payment data:</strong> payments are processed by Paddle.com as Merchant of Record. We do not receive or store your card details. Paddle shares with us your subscription status and customer ID. See <a href="https://www.paddle.com/legal/privacy">Paddle's privacy policy</a>.</li>
<li><strong>Technical data:</strong> standard request logs from our hosting provider (Cloudflare), kept for a short period for security and debugging.</li>
</ul>
<h2>How we use it</h2>
<p>Only to provide the service: authenticate API requests, issue and verify licenses, manage your subscription, and answer support requests. We do not sell personal data and do not use it for advertising.</p>
<h2>Storage</h2>
<p>Data is stored with Cloudflare (Workers, D1, R2). API keys are stored only as a one-way hash.</p>
<h2>Your rights</h2>
<p>You may request access to, correction of, or deletion of your personal data at any time via ${contact}. License records needed to prove a license was granted may be kept for as long as the license is valid.</p>
<h2>Cookies</h2>
<p>Our pages do not use tracking cookies. The Paddle checkout may set cookies needed to process payments.</p>
<hr>
<h1>隱私權政策（中文摘要）</h1>
<p>我們只收集提供服務所需的資料：Email、授權紀錄、訂閱狀態。信用卡資料由 Paddle 處理，我們不會取得。API Key 只以雜湊形式保存。不販售個資、不做廣告用途。你可以隨時透過 ${contact} 要求查詢、更正或刪除你的資料。</p>`);
  }

  if (path === "/refund") {
    return shell(env, "Refund Policy", `<h1>Refund Policy</h1>${updated}
<p>${paddle}</p>
<h2>14-day money-back guarantee</h2>
<p>If you are not satisfied, you can request a full refund within 14 days of your first payment or of an annual renewal. Licenses issued during a refunded period are revoked, so you may not publish new works with those tracks.</p>
<h2>How to request a refund</h2>
<p>Contact Paddle through the link in your order receipt email, or visit <a href="https://paddle.net">paddle.net</a> to find your order. You can also contact us via ${contact} and we will arrange it.</p>
<h2>Cancellation</h2>
<p>You may cancel automatic renewal at any time. Your access continues until the end of the current paid year, and no further charges are made.</p>
<hr>
<h1>退款政策（中文摘要）</h1>
<p>首次付款或每年續訂後 14 天內，可申請全額退款。退款後該期間取得的授權將失效。請透過收據 Email 中的 Paddle 連結、<a href="https://paddle.net">paddle.net</a>，或 ${contact} 申請。可隨時取消自動續訂，已付費期間內仍可使用。</p>`);
  }
  return null;
}
