import { Account, canLicense } from "./auth";
import { getTrack, TrackRow } from "./tracks";
import { Env, HttpError, randomId, signDownload } from "./util";

export interface LicenseRow {
  id: string;
  account_id: string;
  track_code: string;
  project: string;
  terms_version: string;
  issued_at: string;
}

export async function issueLicense(env: Env, account: Account, code: string, project: string, baseUrl: string) {
  if (!canLicense(account)) {
    throw new HttpError(402, "subscription_inactive", "An active subscription is required to license tracks.");
  }
  const track = await getTrack(env, code);

  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const used = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM licenses WHERE account_id = ? AND issued_at >= ?",
  )
    .bind(account.id, since.replace(/\.\d{3}Z$/, "Z"))
    .first<{ n: number }>();
  const limit = Number(env.DAILY_LICENSE_LIMIT) || 100;
  if ((used?.n ?? 0) >= limit) {
    throw new HttpError(429, "daily_limit", `Daily limit of ${limit} licenses reached. Try again tomorrow.`);
  }

  const id = `ELH-LIC-${randomId(6).toUpperCase()}`;
  await env.DB.prepare(
    "INSERT INTO licenses (id, account_id, track_code, project, terms_version) VALUES (?, ?, ?, ?, ?)",
  )
    .bind(id, account.id, track.code, project.slice(0, 200), env.TERMS_VERSION)
    .run();
  const license = (await env.DB.prepare("SELECT * FROM licenses WHERE id = ?").bind(id).first<LicenseRow>())!;
  return { license: presentLicense(license, track, baseUrl), download: await downloadLink(env, license, track, baseUrl) };
}

export async function downloadLink(env: Env, license: LicenseRow, track: TrackRow, baseUrl: string) {
  const ttl = Number(env.DOWNLOAD_TTL_SECONDS) || 900;
  const exp = Math.floor(Date.now() / 1000) + ttl;
  const token = await signDownload(env.DOWNLOAD_SECRET, { lic: license.id, key: track.wav_key, exp });
  return { url: `${baseUrl}/v1/download/${token}`, expires_at: new Date(exp * 1000).toISOString() };
}

export function presentLicense(l: LicenseRow, track: Pick<TrackRow, "code" | "title_zh" | "title_en" | "artist">, baseUrl: string) {
  return {
    id: l.id,
    track: { code: track.code, title_zh: track.title_zh, title_en: track.title_en, artist: track.artist },
    project: l.project,
    terms_version: l.terms_version,
    issued_at: l.issued_at,
    certificate_url: `${baseUrl}/v1/licenses/${l.id}/certificate`,
    verify_url: `${baseUrl}/v1/licenses/${l.id}/verify`,
  };
}

type LicenseJoin = LicenseRow & { title_zh: string; title_en: string; artist: string; code: string; email: string };

export async function findLicense(env: Env, id: string): Promise<LicenseJoin> {
  const row = await env.DB.prepare(
    `SELECT l.*, t.code, t.title_zh, t.title_en, t.artist, a.email
       FROM licenses l JOIN tracks t ON t.code = l.track_code JOIN accounts a ON a.id = l.account_id
      WHERE l.id = ?`,
  )
    .bind(id)
    .first<LicenseJoin>();
  if (!row) throw new HttpError(404, "license_not_found", "License not found.");
  return row;
}

export function maskEmail(email: string): string {
  const [user, domain] = email.split("@");
  return `${user.slice(0, 2)}***@${domain}`;
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function certificateHtml(l: LicenseJoin, brand: string): string {
  return `<!DOCTYPE html>
<html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(brand)} License ${esc(l.id)}</title>
<style>
body{font-family:system-ui,-apple-system,"Noto Sans TC",sans-serif;max-width:720px;margin:40px auto;padding:0 20px;color:#1d1d1f;line-height:1.6}
.card{border:1px solid #d2d2d7;border-radius:12px;padding:28px}
h1{font-size:22px;margin:0 0 4px} .muted{color:#6e6e73;font-size:14px}
dl{display:grid;grid-template-columns:140px 1fr;gap:8px 16px;margin:24px 0} dt{color:#6e6e73} dd{margin:0}
@media print{body{margin:0}}
</style></head><body><div class="card">
<h1>${esc(brand)} Music License Certificate／音樂授權證明</h1>
<div class="muted">License ID ${esc(l.id)}</div>
<dl>
<dt>Track 曲目</dt><dd>${esc(l.code)} · ${esc(l.title_zh)} / ${esc(l.title_en)}</dd>
<dt>Artist 創作者</dt><dd>${esc(l.artist)}</dd>
<dt>Licensee 被授權人</dt><dd>${esc(maskEmail(l.email))}</dd>
<dt>Project 專案</dt><dd>${esc(l.project || "—")}</dd>
<dt>Issued 授權日期</dt><dd>${esc(l.issued_at)}</dd>
<dt>Terms 條款版本</dt><dd>${esc(l.terms_version)}</dd>
</dl>
<p>This track may be used in works published while the subscription was active. Those works stay licensed after the subscription ends.
Reselling or redistributing the track on its own, registering it with Content ID, and using it to train AI models are not allowed.</p>
<p>訂閱期間發布的作品可永久使用本曲，訂閱結束後仍然有效。禁止單獨轉售或散布本曲、登記 Content ID，以及用於訓練 AI 模型。</p>
</div></body></html>`;
}
