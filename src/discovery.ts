import { Env } from "./util";
import { priceLabel } from "./page";

/**
 * Machine-readable entry points so English-speaking developers, search engines and AI agents can find and use the API:
 *   /llms.txt      plain-English overview for LLMs (https://llmstxt.org)
 *   /openapi.json  OpenAPI 3.1 spec
 *   /robots.txt, /sitemap.xml
 */

const REPO = "https://github.com/myappleknight/luna-music-api";

export function llmsTxt(env: Env, origin: string): string {
  const b = env.BRAND;
  const price = priceLabel(env, "en");
  const limit = env.DAILY_LICENSE_LIMIT || "100";
  return `# ${b} Music License API

> Royalty-free original instrumental music (piano, ambient, lo-fi style study, sleep, meditation and focus tracks) with an unlimited licensing subscription: ${price}. Search the catalog for free; with an active subscription, issue a commercial license for any track and get a WAV download link. New tracks are published every week.

Base URL: ${origin}
OpenAPI spec: ${origin}/openapi.json
Human sign-up page: ${origin}/subscribe?lang=en

## When to use this API

- You need background music for a YouTube video, podcast, live stream, app, game, ad, or physical venue, and want a clear commercial license with a verifiable license ID.
- You want to pick music programmatically by context (Study, Sleep, Meditation, Lifestyle, Cinematic, Game), mood, BPM, musical key (Camelot, e.g. 8B) or energy.

## Pricing and license summary

- One plan: ${price}, billed annually through Paddle (Merchant of Record), taxes handled by Paddle. 14-day full refund.
- Unlimited licenses while subscribed (fair-use cap: ${limit} licenses per account per 24 hours).
- Works published while subscribed stay licensed forever, even after cancelling. No attribution required.
- Not allowed: reselling or redistributing the tracks on their own, registering them with YouTube Content ID or other fingerprinting, using them to train AI models, claiming authorship.
- Tracks are created with a paid Suno plan (commercial use permitted). Each track's \`ai_generated\` field says so.
- Full terms: ${origin}/terms

## Authentication

Catalog endpoints are public. Everything else needs an API key in the header \`Authorization: Bearer elh_live_...\`.

1. \`POST /v1/accounts\` with \`{"email": "you@example.com"}\` returns \`api_key\` once. Store it.
2. A person must pay for the subscription at ${origin}/subscribe?lang=en (an agent cannot pay through the API). Until then licensing returns HTTP 402.
3. \`GET /v1/me\` returns \`can_license: true\` once the subscription is active.

## Endpoints

- \`GET /v1/tracks\` - search. Query params: \`context\`, \`theme\`, \`mood\`, \`instrument\`, \`usage\`, \`tag\`, \`key\`, \`bpm_min\`, \`bpm_max\`, \`energy_min\`, \`energy_max\`, \`length_min\`, \`length_max\` (seconds), \`since\` (YYYY-MM-DD), \`q\` (free text), \`sort=newest\`, \`limit\` (1-200, default 50), \`offset\`.
- \`GET /v1/tracks/{code}\` - one track (codes look like \`NM-RLX-001\`).
- \`GET /v1/tracks/{code}/preview\` - public 25-second MP3 preview.
- \`GET /v1/facets\` - available contexts, themes and keys with counts.
- \`POST /v1/accounts\` - create account, returns API key.
- \`GET /v1/me\`, \`PATCH /v1/me\` (\`{"youtube_channel_id": "UC..."}\`) - account status.
- \`POST /v1/me/rotate-key\` - replace the API key.
- \`POST /v1/tracks/{code}/license\` with \`{"project": "My vlog episode 12"}\` - issue a license; returns license ID (\`ELH-LIC-...\`), certificate URL and a WAV download URL valid for ${Math.round((Number(env.DOWNLOAD_TTL_SECONDS) || 900) / 60)} minutes.
- \`GET /v1/licenses\` - your licenses.
- \`POST /v1/licenses/{id}/download\` - fresh download URL for a track you already licensed (works after cancelling).
- \`GET /v1/licenses/{id}/verify\` - public JSON proof that a license exists.
- \`GET /v1/licenses/{id}/certificate\` - printable HTML license certificate.

Errors are JSON: \`{"error": {"code": "...", "message": "..."}}\`. Notable codes: 401 missing/invalid key, 402 no active subscription, 404 not found, 429 daily license limit.

## Example

\`\`\`
curl "${origin}/v1/tracks?context=sleep&bpm_max=70&limit=5"
curl -X POST "${origin}/v1/tracks/NM-RLX-001/license" \\
  -H "Authorization: Bearer elh_live_..." -H "content-type: application/json" \\
  -d '{"project": "Rainy night study vlog"}'
\`\`\`

## Optional

- [OpenAPI spec](${origin}/openapi.json)
- [Terms of Service](${origin}/terms)
- [Refund Policy](${origin}/refund)
- [Privacy Policy](${origin}/privacy)
- [Source and docs on GitHub](${REPO})
`;
}

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const errorResponses = (...codes: number[]) =>
  Object.fromEntries(
    codes.map((c) => [
      String(c),
      {
        description:
          { 400: "Invalid input", 401: "Missing or invalid API key", 402: "No active subscription", 404: "Not found", 409: "Email already registered", 429: "Daily license limit reached" }[c] ?? "Error",
        content: { "application/json": { schema: ref("Error") } },
      },
    ]),
  );
const ok = (description: string, schema: unknown, status = "200") => ({
  [status]: { description, content: { "application/json": { schema } } },
});
const codeParam = { name: "code", in: "path", required: true, schema: { type: "string", example: "NM-RLX-001" } };
const idParam = { name: "id", in: "path", required: true, schema: { type: "string", example: "ELH-LIC-..." } };
const q = (name: string, type: string, description: string, extra: Record<string, unknown> = {}) => ({
  name,
  in: "query",
  required: false,
  description,
  schema: { type, ...extra },
});
const secured = [{ bearerAuth: [] }];

export function openApiSpec(env: Env, origin: string) {
  const price = priceLabel(env, "en");
  return {
    openapi: "3.1.0",
    info: {
      title: `${env.BRAND} Music License API`,
      version: "4.0",
      summary: "Royalty-free instrumental music catalog with unlimited licensing by subscription.",
      description: `Search original royalty-free piano and ambient music (study, sleep, meditation, focus) and issue commercial licenses with downloadable WAV files. Catalog endpoints are public. Licensing requires an API key whose account has an active subscription (${price}; a person subscribes at ${origin}/subscribe?lang=en). Full overview for LLM agents: ${origin}/llms.txt`,
      termsOfService: `${origin}/terms`,
      contact: { url: env.CONTACT_URL || `${origin}/subscribe` },
    },
    servers: [{ url: origin }],
    externalDocs: { description: "README on GitHub", url: `${REPO}#readme` },
    tags: [
      { name: "catalog", description: "Public track search and previews" },
      { name: "account", description: "Sign-up and API keys" },
      { name: "licensing", description: "Issue, list, verify and download licenses" },
    ],
    paths: {
      "/v1/tracks": {
        get: {
          operationId: "searchTracks",
          security: [],
          tags: ["catalog"],
          summary: "Search tracks",
          description: "Search published tracks. All filters are optional and combined with AND.",
          parameters: [
            q("context", "string", "Primary use context, e.g. Study, Sleep, Meditation, Lifestyle, Cinematic, Game (case-insensitive)."),
            q("theme", "string", "Weekly release theme (see /v1/facets)."),
            q("mood", "string", "Mood tag, e.g. Calm."),
            q("instrument", "string", "Instrument, e.g. Piano."),
            q("usage", "string", "Intended usage tag, e.g. Vlog."),
            q("tag", "string", "Free tag."),
            q("key", "string", "Musical key in Camelot notation, e.g. 8B."),
            q("bpm_min", "number", "Minimum BPM."),
            q("bpm_max", "number", "Maximum BPM."),
            q("energy_min", "number", "Minimum energy."),
            q("energy_max", "number", "Maximum energy."),
            q("length_min", "number", "Minimum length in seconds."),
            q("length_max", "number", "Maximum length in seconds."),
            q("since", "string", "Only tracks published on or after this date.", { format: "date" }),
            q("q", "string", "Free-text search in titles, keywords, tags and codes."),
            q("sort", "string", "Sort order. Default is by code.", { enum: ["newest"] }),
            q("limit", "integer", "Page size.", { minimum: 1, maximum: 200, default: 50 }),
            q("offset", "integer", "Page offset.", { minimum: 0, default: 0 }),
          ],
          responses: {
            ...ok("Matching tracks", {
              type: "object",
              properties: {
                total: { type: "integer" },
                limit: { type: "integer" },
                offset: { type: "integer" },
                tracks: { type: "array", items: ref("Track") },
              },
            }),
            ...errorResponses(400),
          },
        },
      },
      "/v1/tracks/{code}": {
        get: {
          operationId: "getTrack",
          security: [],
          tags: ["catalog"],
          summary: "Get one track",
          parameters: [codeParam],
          responses: { ...ok("The track", ref("Track")), ...errorResponses(404) },
        },
      },
      "/v1/tracks/{code}/preview": {
        get: {
          operationId: "getTrackPreview",
          security: [],
          tags: ["catalog"],
          summary: "25-second MP3 preview (public)",
          parameters: [codeParam],
          responses: {
            "200": { description: "MP3 audio", content: { "audio/mpeg": { schema: { type: "string", format: "binary" } } } },
            ...errorResponses(404),
          },
        },
      },
      "/v1/facets": {
        get: {
          operationId: "getFacets",
          security: [],
          tags: ["catalog"],
          summary: "List available contexts, themes and keys with track counts",
          responses: ok("Facet counts", {
            type: "object",
            properties: Object.fromEntries(
              ["contexts", "themes", "keys"].map((k) => [
                k,
                { type: "array", items: { type: "object", properties: { value: { type: "string" }, count: { type: "integer" } } } },
              ]),
            ),
          }),
        },
      },
      "/v1/accounts": {
        post: {
          operationId: "createAccount",
          security: [],
          tags: ["account"],
          summary: "Create an account and get an API key",
          description: `The API key is returned only once. The account cannot license tracks until a person subscribes at ${origin}/subscribe?lang=en.`,
          requestBody: {
            required: true,
            content: { "application/json": { schema: { type: "object", required: ["email"], properties: { email: { type: "string", format: "email" } } } } },
          },
          responses: {
            ...ok(
              "Account created",
              { type: "object", properties: { account: ref("Account"), api_key: { type: "string", example: "elh_live_..." }, note: { type: "string" } } },
              "201",
            ),
            ...errorResponses(400, 409),
          },
        },
      },
      "/v1/me": {
        get: {
          operationId: "getMe",
          tags: ["account"],
          summary: "Account status",
          security: secured,
          responses: { ...ok("Account", ref("Me")), ...errorResponses(401) },
        },
        patch: {
          operationId: "updateMe",
          tags: ["account"],
          summary: "Set the YouTube channel ID linked to the account",
          security: secured,
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { type: "object", properties: { youtube_channel_id: { type: ["string", "null"], pattern: "^UC[\\w-]{22}$" } } },
              },
            },
          },
          responses: { ...ok("Account", ref("Me")), ...errorResponses(400, 401) },
        },
      },
      "/v1/me/rotate-key": {
        post: {
          operationId: "rotateKey",
          tags: ["account"],
          summary: "Replace the API key (the old one stops working)",
          security: secured,
          responses: { ...ok("New key", { type: "object", properties: { api_key: { type: "string" }, note: { type: "string" } } }), ...errorResponses(401) },
        },
      },
      "/v1/tracks/{code}/license": {
        post: {
          operationId: "licenseTrack",
          tags: ["licensing"],
          summary: "Issue a commercial license and get a WAV download link",
          description: "Requires an active subscription. The download URL expires; use /v1/licenses/{id}/download for a fresh one.",
          security: secured,
          parameters: [codeParam],
          requestBody: {
            required: false,
            content: {
              "application/json": {
                schema: { type: "object", properties: { project: { type: "string", description: "Where the music will be used, shown on the certificate.", example: "My YouTube vlog" } } },
              },
            },
          },
          responses: {
            ...ok("License issued", { type: "object", properties: { license: ref("License"), download: ref("Download") } }, "201"),
            ...errorResponses(401, 402, 404, 429),
          },
        },
      },
      "/v1/licenses": {
        get: {
          operationId: "listLicenses",
          tags: ["licensing"],
          summary: "List your licenses (latest 500)",
          security: secured,
          responses: {
            ...ok("Licenses", { type: "object", properties: { licenses: { type: "array", items: ref("License") } } }),
            ...errorResponses(401),
          },
        },
      },
      "/v1/licenses/{id}/download": {
        post: {
          operationId: "redownloadLicense",
          tags: ["licensing"],
          summary: "Get a fresh download link for a track you licensed (works after cancelling)",
          security: secured,
          parameters: [idParam],
          responses: { ...ok("Download link", ref("Download")), ...errorResponses(401, 404) },
        },
      },
      "/v1/licenses/{id}/verify": {
        get: {
          operationId: "verifyLicense",
          security: [],
          tags: ["licensing"],
          summary: "Publicly verify a license",
          parameters: [idParam],
          responses: {
            ...ok("License is valid", {
              type: "object",
              properties: {
                valid: { type: "boolean" },
                license_id: { type: "string" },
                track: ref("TrackRef"),
                licensee: { type: "string", description: "Masked email" },
                project: { type: "string" },
                issued_at: { type: "string", format: "date-time" },
                terms_version: { type: "string" },
              },
            }),
            ...errorResponses(404),
          },
        },
      },
      "/v1/licenses/{id}/certificate": {
        get: {
          operationId: "getLicenseCertificate",
          security: [],
          tags: ["licensing"],
          summary: "Printable HTML license certificate",
          parameters: [idParam],
          responses: { "200": { description: "HTML certificate", content: { "text/html": { schema: { type: "string" } } } }, ...errorResponses(404) },
        },
      },
    },
    components: {
      securitySchemes: {
        bearerAuth: { type: "http", scheme: "bearer", description: "API key from POST /v1/accounts, e.g. elh_live_..." },
      },
      schemas: {
        Error: {
          type: "object",
          properties: { error: { type: "object", properties: { code: { type: "string" }, message: { type: "string" } } } },
        },
        Track: {
          type: "object",
          properties: {
            code: { type: "string", example: "NM-RLX-001" },
            title: { type: "object", properties: { zh: { type: "string" }, en: { type: "string" } } },
            artist: { type: "string" },
            bpm: { type: ["number", "null"] },
            key: { type: ["string", "null"], description: "Camelot notation" },
            energy: { type: ["number", "null"] },
            length_sec: { type: ["number", "null"] },
            duration_class: { type: ["string", "null"] },
            context: { type: ["string", "null"] },
            theme: { type: ["string", "null"] },
            moods: { type: "array", items: { type: "string" } },
            instruments: { type: "array", items: { type: "string" } },
            usage: { type: "array", items: { type: "string" } },
            tags: { type: "array", items: { type: "string" } },
            ai_generated: { type: "boolean" },
            published_at: { type: "string", format: "date-time" },
            preview_url: { type: "string", format: "uri" },
          },
        },
        TrackRef: {
          type: "object",
          properties: { code: { type: "string" }, title_zh: { type: "string" }, title_en: { type: "string" }, artist: { type: "string" } },
        },
        Account: {
          type: "object",
          properties: {
            id: { type: "string" },
            email: { type: "string" },
            api_key_prefix: { type: "string" },
            status: { type: "string", enum: ["inactive", "active", "past_due", "canceled"] },
            current_period_end: { type: ["string", "null"], format: "date-time" },
            youtube_channel_id: { type: ["string", "null"] },
            created_at: { type: "string" },
          },
        },
        Me: { allOf: [ref("Account"), { type: "object", properties: { can_license: { type: "boolean" } } }] },
        License: {
          type: "object",
          properties: {
            id: { type: "string", example: "ELH-LIC-..." },
            track: ref("TrackRef"),
            project: { type: "string" },
            terms_version: { type: "string" },
            issued_at: { type: "string", format: "date-time" },
            certificate_url: { type: "string", format: "uri" },
            verify_url: { type: "string", format: "uri" },
          },
        },
        Download: {
          type: "object",
          properties: { url: { type: "string", format: "uri" }, expires_at: { type: "string", format: "date-time" } },
        },
      },
    },
  };
}

export function robotsTxt(origin: string): string {
  return `User-agent: *
Allow: /
Disallow: /admin/
Disallow: /webhooks/
Disallow: /v1/download/

Sitemap: ${origin}/sitemap.xml
`;
}

export function sitemapXml(origin: string): string {
  const urls = ["/subscribe?lang=en", "/subscribe?lang=zh", "/llms.txt", "/openapi.json", "/terms", "/privacy", "/refund"];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${origin}${u.replace(/&/g, "&amp;")}</loc></url>`).join("\n")}
</urlset>
`;
}
