import { authenticate, canLicense, createAccount, rotateKey } from "./auth";
import { certificateHtml, downloadLink, findLicense, issueLicense, maskEmail, presentLicense, LicenseRow } from "./licenses";
import { handlePaddleWebhook } from "./paddle";
import { pickLang, subscribePage } from "./page";
import { llmsTxt, openApiSpec, robotsTxt, sitemapXml } from "./discovery";
import { legalPage } from "./legal";
import { facets, getTrack, present, searchTracks, TrackRow } from "./tracks";
import { Env, HttpError, json, safeEqual, sha256Hex, verifyDownload } from "./util";

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, PATCH, OPTIONS",
  "access-control-allow-headers": "authorization, content-type, x-api-key",
};

async function readJson<T>(request: Request): Promise<T> {
  try {
    return (await request.json()) as T;
  } catch {
    throw new HttpError(400, "invalid_json", "Request body must be JSON.");
  }
}

async function streamObject(env: Env, key: string, request: Request, filename: string, cache: string) {
  const object = await env.MUSIC.get(key, { range: request.headers });
  if (!object) throw new HttpError(404, "file_missing", "Audio file is missing.");
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("etag", object.httpEtag);
  headers.set("cache-control", cache);
  headers.set("accept-ranges", "bytes");
  headers.set("content-disposition", `attachment; filename="${filename}"`);
  let status = 200;
  if (request.headers.has("range") && object.range && "offset" in object.range) {
    const start = object.range.offset ?? 0;
    const end = start + (object.range.length ?? object.size - start) - 1;
    headers.set("content-range", `bytes ${start}-${end}/${object.size}`);
    status = 206;
  }
  return new Response((object as R2ObjectBody).body, { status, headers });
}

async function route(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const base = url.origin;
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const m = request.method;
  let match: RegExpMatchArray | null;

  if (m === "OPTIONS") return new Response(null, { headers: CORS });

  if (m === "GET" && (path === "/terms" || path === "/privacy" || path === "/refund")) {
    return new Response(legalPage(env, path), {
      headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=300" },
    });
  }
  // ---------- discovery (English, for developers, search engines and AI agents) ----------
  const text = (body: string, type: string) =>
    new Response(body, { headers: { "content-type": `${type}; charset=utf-8`, "cache-control": "public, max-age=3600" } });
  if (m === "GET" && (path === "/llms.txt" || path === "/.well-known/llms.txt")) return text(llmsTxt(env, base), "text/plain");
  if (m === "GET" && (path === "/openapi.json" || path === "/.well-known/openapi.json" || path === "/v1/openapi.json")) {
    return json(openApiSpec(env, base), 200, { "cache-control": "public, max-age=3600" });
  }
  if (m === "GET" && path === "/robots.txt") return text(robotsTxt(base), "text/plain");
  if (m === "GET" && path === "/sitemap.xml") return text(sitemapXml(base), "application/xml");

  if (m === "GET" && (path === "/subscribe" || (path === "/" && request.headers.get("accept")?.includes("text/html")))) {
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM tracks WHERE status = 'active' AND publish_at <= ?")
      .bind(new Date().toISOString())
      .first<{ n: number }>();
    const explicit = url.searchParams.has("lang");
    return new Response(subscribePage(env, { tracks: n?.n ?? 0 }, pickLang(request, url), base), {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "public, max-age=300",
        "content-language": pickLang(request, url) === "zh" ? "zh-Hant" : "en",
        ...(explicit ? {} : { vary: "Accept-Language" }),
      },
    });
  }
  if (path === "/" || path === "/v1") {
    return json({
      name: `${env.BRAND} Music License API`,
      version: "4.0",
      description: "Royalty-free instrumental music catalog with unlimited commercial licensing by subscription.",
      openapi: `${base}/openapi.json`,
      llms_txt: `${base}/llms.txt`,
      subscribe: `${base}/subscribe?lang=en`,
      docs: "https://github.com/myappleknight/luna-music-api#readme",
      terms_version: env.TERMS_VERSION,
    });
  }
  if (path === "/v1/health") return json({ ok: true });

  // ---------- catalog (public) ----------
  if (m === "GET" && path === "/v1/tracks") {
    const r = await searchTracks(env, url);
    return json({ total: r.total, limit: r.limit, offset: r.offset, tracks: r.rows.map((t) => present(t, base)) });
  }
  if (m === "GET" && path === "/v1/facets") return json(await facets(env));
  if (m === "GET" && (match = path.match(/^\/v1\/tracks\/([\w-]+)$/))) {
    return json(present(await getTrack(env, match[1]), base));
  }
  if (m === "GET" && (match = path.match(/^\/v1\/tracks\/([\w-]+)\/preview$/))) {
    const t = await getTrack(env, match[1]);
    return streamObject(env, t.preview_key, request, `${t.code}-preview.mp3`, "public, max-age=86400");
  }

  // ---------- accounts ----------
  if (m === "POST" && path === "/v1/accounts") {
    const body = await readJson<{ email?: string }>(request);
    const { account, apiKey } = await createAccount(env, body.email ?? "");
    return json(
      {
        account,
        api_key: apiKey,
        note: "Store this key now; it is shown only once. Subscribe to activate licensing.",
      },
      201,
    );
  }
  if (path === "/v1/me") {
    const account = await authenticate(env, request);
    if (m === "PATCH") {
      const body = await readJson<{ youtube_channel_id?: string | null }>(request);
      const ch = body.youtube_channel_id ?? null;
      if (ch !== null && !/^UC[\w-]{22}$/.test(ch)) {
        throw new HttpError(400, "invalid_channel", "youtube_channel_id must look like UCxxxxxxxxxxxxxxxxxxxxxx.");
      }
      await env.DB.prepare("UPDATE accounts SET youtube_channel_id = ? WHERE id = ?").bind(ch, account.id).run();
      account.youtube_channel_id = ch;
    }
    return json({ ...account, can_license: canLicense(account) });
  }
  if (m === "POST" && path === "/v1/me/rotate-key") {
    const account = await authenticate(env, request);
    return json({ api_key: await rotateKey(env, account), note: "The old key no longer works." });
  }

  // ---------- licensing ----------
  if (m === "POST" && (match = path.match(/^\/v1\/tracks\/([\w-]+)\/license$/))) {
    const account = await authenticate(env, request);
    const body = request.headers.get("content-type")?.includes("json")
      ? await readJson<{ project?: string }>(request)
      : {};
    return json(await issueLicense(env, account, match[1], String(body.project ?? ""), base), 201);
  }
  if (m === "GET" && path === "/v1/licenses") {
    const account = await authenticate(env, request);
    const { results } = await env.DB.prepare(
      `SELECT l.*, t.code, t.title_zh, t.title_en, t.artist FROM licenses l JOIN tracks t ON t.code = l.track_code
        WHERE l.account_id = ? ORDER BY l.issued_at DESC LIMIT 500`,
    )
      .bind(account.id)
      .all<LicenseRow & { code: string; title_zh: string; title_en: string; artist: string }>();
    return json({ licenses: results.map((l) => presentLicense(l, l, base)) });
  }
  if (m === "POST" && (match = path.match(/^\/v1\/licenses\/([\w-]+)\/download$/))) {
    // re-download a track you already licensed (works even after the subscription ends)
    const account = await authenticate(env, request);
    const l = await findLicense(env, match[1]);
    if (l.account_id !== account.id) throw new HttpError(404, "license_not_found", "License not found.");
    const track = await env.DB.prepare("SELECT * FROM tracks WHERE code = ?").bind(l.track_code).first<TrackRow>();
    if (!track) throw new HttpError(404, "track_not_found", "Track was removed from the catalog.");
    return json(await downloadLink(env, l, track, base));
  }
  if (m === "GET" && (match = path.match(/^\/v1\/licenses\/([\w-]+)\/verify$/))) {
    const l = await findLicense(env, match[1]);
    return json({
      valid: true,
      license_id: l.id,
      track: { code: l.code, title_zh: l.title_zh, title_en: l.title_en, artist: l.artist },
      licensee: maskEmail(l.email),
      project: l.project,
      issued_at: l.issued_at,
      terms_version: l.terms_version,
    });
  }
  if (m === "GET" && (match = path.match(/^\/v1\/licenses\/([\w-]+)\/certificate$/))) {
    const l = await findLicense(env, match[1]);
    return new Response(certificateHtml(l, env.BRAND), { headers: { "content-type": "text/html; charset=utf-8" } });
  }
  if (m === "GET" && (match = path.match(/^\/v1\/download\/([\w.-]+)$/))) {
    const claims = await verifyDownload(env.DOWNLOAD_SECRET, match[1]);
    const name = claims.key.split("/").pop() ?? "track.wav";
    return streamObject(env, claims.key, request, name, "private, no-store");
  }

  // ---------- admin (manual activation, e.g. before Paddle is approved) ----------
  if (m === "POST" && (match = path.match(/^\/admin\/accounts\/([^/]+)\/status$/))) {
    const token = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
    if (!env.ADMIN_TOKEN || token.length < 32 || !safeEqual(await sha256Hex(token), await sha256Hex(env.ADMIN_TOKEN))) {
      throw new HttpError(401, "unauthorized", "Admin token required.");
    }
    const body = await readJson<{ status?: string; until?: string }>(request);
    if (!["active", "inactive", "canceled", "past_due"].includes(body.status ?? "")) {
      throw new HttpError(400, "invalid_status", "status must be active, inactive, canceled or past_due.");
    }
    if (body.until && Number.isNaN(Date.parse(body.until))) throw new HttpError(400, "invalid_until", "until must be a date.");
    const key = decodeURIComponent(match[1]);
    const res = await env.DB.prepare(
      `UPDATE accounts SET status = ?, provider = COALESCE(provider, 'manual'),
         current_period_end = COALESCE(?, current_period_end) WHERE id = ? OR email = ?`,
    )
      .bind(body.status, body.until ? new Date(body.until).toISOString().replace(/\.\d{3}Z$/, "Z") : null, key, key.toLowerCase())
      .run();
    if (!res.meta.changes) throw new HttpError(404, "account_not_found", "Account not found.");
    return json({ ok: true });
  }

  // ---------- payments ----------
  if (m === "POST" && path === "/webhooks/paddle") return json(await handlePaddleWebhook(env, request));

  throw new HttpError(404, "not_found", "No such endpoint.");
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    let response: Response;
    try {
      response = await route(request, env);
    } catch (err) {
      if (err instanceof HttpError) {
        response = json({ error: { code: err.code, message: err.message } }, err.status);
      } else {
        console.error(err);
        response = json({ error: { code: "internal", message: "Unexpected error." } }, 500);
      }
    }
    const headers = new Headers(response.headers);
    for (const [k, v] of Object.entries(CORS)) headers.set(k, v);
    return new Response(response.body, { status: response.status, headers });
  },
} satisfies ExportedHandler<Env>;
