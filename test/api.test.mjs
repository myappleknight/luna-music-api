// Integration tests: run the worker with `wrangler dev --local` against a throwaway local D1 + R2.
//   npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PADDLE_SECRET = "pdl_test_secret";
const PORT = 8799;
const STATE = mkdtempSync(join(tmpdir(), "elh-test-"));
let server;

const wr = (...args) => execFileSync("npx", ["wrangler", ...args, "--persist-to", STATE], { stdio: "pipe" });
const sql = (command) => wr("d1", "execute", "elh-music", "--local", "--command", command);
const call = (path, init = {}) => fetch(`http://127.0.0.1:${PORT}${path}`, init);
const auth = (key, init = {}) => ({ ...init, headers: { ...(init.headers ?? {}), authorization: `Bearer ${key}` } });

function paddle(body) {
  const raw = JSON.stringify(body);
  const ts = Math.floor(Date.now() / 1000);
  const h1 = createHmac("sha256", PADDLE_SECRET).update(`${ts}:${raw}`).digest("hex");
  return call("/webhooks/paddle", { method: "POST", body: raw, headers: { "paddle-signature": `ts=${ts};h1=${h1}` } });
}

before(async () => {
  wr("d1", "migrations", "apply", "elh-music", "--local");
  const row = (code, ctx, pub, status = "active") =>
    `('${code}','雨夜靜心','Rainy Night Calm',63,'8B','${ctx}','Calm, Sleep','tracks/${code}/${code}.wav','tracks/${code}/${code}-preview.mp3','${status}','${pub}')`;
  sql(`INSERT INTO tracks (code,title_zh,title_en,bpm,musical_key,primary_context,moods,wav_key,preview_key,status,publish_at) VALUES
    ${row("NM-RLX-001", "Study", "2026-01-01T00:00:00Z")},
    ${row("NM-RLX-002", "Sleep", "2026-01-01T00:00:00Z")},
    ${row("NM-RLX-003", "Sleep", "2099-01-04T00:00:00Z")},
    ${row("NM-RLX-004", "Sleep", "2026-01-01T00:00:00Z", "hidden")}`);
  for (const c of ["NM-RLX-001", "NM-RLX-002"]) {
    for (const [key, body] of [[`tracks/${c}/${c}.wav`, "RIFF-full-wav-" + c], [`tracks/${c}/${c}-preview.mp3`, "ID3-preview-" + c]]) {
      const f = join(STATE, "upload.bin");
      writeFileSync(f, body);
      wr("r2", "object", "put", `elh-music-private/${key}`, "--local", "--file", f);
    }
  }
  const vars = {
    DAILY_LICENSE_LIMIT: "2",
    DOWNLOAD_SECRET: "test-download-secret-0123456789abcdef",
    PADDLE_WEBHOOK_SECRET: PADDLE_SECRET,
    ADMIN_TOKEN: "admin-token-0123456789abcdef0123456789",
  };
  server = spawn("npx", ["wrangler", "dev", "--local", "--port", String(PORT), "--persist-to", STATE,
    ...Object.entries(vars).flatMap(([k, v]) => ["--var", `${k}:${v}`])], { stdio: "ignore", detached: true });
  for (let i = 0; i < 120; i++) {
    try { if ((await call("/v1/health")).ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("wrangler dev did not start");
});
after(() => {
  try { process.kill(-server.pid); } catch {}
  rmSync(STATE, { recursive: true, force: true });
});

test("catalog hides future and hidden tracks, filters work", async () => {
  const all = await (await call("/v1/tracks")).json();
  assert.deepEqual(all.tracks.map((t) => t.code), ["NM-RLX-001", "NM-RLX-002"]);
  const sleep = await (await call("/v1/tracks?context=sleep&mood=sleep&bpm_max=70")).json();
  assert.deepEqual(sleep.tracks.map((t) => t.code), ["NM-RLX-002"]);
  assert.equal((await call("/v1/tracks/NM-RLX-003")).status, 404);
  assert.equal((await call("/v1/tracks/NM-RLX-004")).status, 404);
  const preview = await call("/v1/tracks/NM-RLX-001/preview");
  assert.equal(await preview.text(), "ID3-preview-NM-RLX-001");
});

test("full subscription → license → download flow", async () => {
  const signup = await call("/v1/accounts", { method: "POST", body: JSON.stringify({ email: "Fan@Example.com" }) });
  assert.equal(signup.status, 201);
  const { account, api_key } = await signup.json();
  assert.match(api_key, /^elh_live_/);

  assert.equal((await call("/v1/tracks/NM-RLX-001/license", auth(api_key, { method: "POST" }))).status, 402);
  assert.equal((await call("/v1/me")).status, 401);

  const hook = await paddle({
    event_id: "evt_1", event_type: "subscription.activated",
    data: { id: "sub_1", status: "active", customer_id: "ctm_1", custom_data: { account_id: account.id },
            current_billing_period: { ends_at: "2099-01-01T00:00:00.000000Z" } },
  });
  assert.deepEqual(await hook.json(), { handled: true });
  const dup = await paddle({ event_id: "evt_1", event_type: "subscription.activated", data: { id: "sub_1", status: "active" } });
  assert.equal((await dup.json()).reason, "duplicate");

  const me = await (await call("/v1/me", auth(api_key))).json();
  assert.equal(me.can_license, true);

  const lic = await call("/v1/tracks/NM-RLX-001/license", auth(api_key, {
    method: "POST", body: JSON.stringify({ project: "My YouTube vlog" }), headers: { "content-type": "application/json" } }));
  assert.equal(lic.status, 201);
  const { license, download } = await lic.json();
  assert.match(license.id, /^ELH-LIC-/);

  const file = await call(new URL(download.url).pathname);
  assert.equal(file.status, 200);
  assert.equal(await file.text(), "RIFF-full-wav-NM-RLX-001");
  const ranged = await call(new URL(download.url).pathname, { headers: { range: "bytes=0-3" } });
  assert.equal(ranged.status, 206);
  assert.equal(await ranged.text(), "RIFF");

  const tampered = new URL(download.url).pathname.replace(/.$/, (c) => (c === "0" ? "1" : "0"));
  assert.equal((await call(tampered)).status, 403);

  const verify = await (await call(`/v1/licenses/${license.id}/verify`)).json();
  assert.equal(verify.licensee, "fa***@example.com");
  const cert = await call(`/v1/licenses/${license.id}/certificate`);
  assert.match(await cert.text(), /My YouTube vlog/);

  // daily limit is 2 in this test
  assert.equal((await call("/v1/tracks/NM-RLX-002/license", auth(api_key, { method: "POST" }))).status, 201);
  assert.equal((await call("/v1/tracks/NM-RLX-002/license", auth(api_key, { method: "POST" }))).status, 429);

  // cancelled immediately (Paddle sends no billing period, only canceled_at) → access ends now,
  // no new licenses, but old ones still re-download
  await paddle({ event_id: "evt_2", event_type: "subscription.canceled",
    data: { id: "sub_1", status: "canceled", current_billing_period: null, canceled_at: new Date(Date.now() - 1000).toISOString() } });
  const after = await (await call("/v1/me", auth(api_key))).json();
  assert.equal(after.status, "canceled");
  assert.equal(after.can_license, false);
  sql(`DELETE FROM licenses WHERE id != '${license.id}'`);
  assert.equal((await call("/v1/tracks/NM-RLX-002/license", auth(api_key, { method: "POST" }))).status, 402);
  const again = await call(`/v1/licenses/${license.id}/download`, auth(api_key, { method: "POST" }));
  assert.equal(again.status, 200);
});

test("webhook rejects bad signatures", async () => {
  const res = await call("/webhooks/paddle", { method: "POST", body: "{}", headers: { "paddle-signature": `ts=${Math.floor(Date.now()/1000)};h1=deadbeef` } });
  assert.equal(res.status, 401);
});

test("admin can activate an account manually", async () => {
  const { api_key } = await (await call("/v1/accounts", { method: "POST", body: JSON.stringify({ email: "early@example.com" }) })).json();
  const body = JSON.stringify({ status: "active", until: "2099-01-01" });
  assert.equal((await call("/admin/accounts/early@example.com/status", { method: "POST", body, headers: { authorization: "Bearer wrong-token-wrong-token-wrong-token" } })).status, 401);
  const ok = await call("/admin/accounts/early@example.com/status", { method: "POST", body, headers: { authorization: "Bearer admin-token-0123456789abcdef0123456789" } });
  assert.equal(ok.status, 200);
  assert.equal((await (await call("/v1/me", auth(api_key))).json()).can_license, true);
});

test("subscription page renders for browsers", async () => {
  const res = await call("/", { headers: { accept: "text/html", "accept-language": "zh-TW,zh;q=0.9,en;q=0.8" } });
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /授權吃到飽/);
  assert.match(html, /lang="zh-Hant"/);
  assert.match(html, /建立帳號/); // Paddle not configured in tests → manual activation flow
  const api = await (await call("/", { headers: { accept: "application/json" } })).json();
  assert.equal(api.version, "4.0");
});

test("legal pages required by Paddle are public and linked", async () => {
  for (const [path, word] of [["/terms", "Terms of Service"], ["/privacy", "Privacy Policy"], ["/refund", "14-day"]]) {
    const res = await call(path);
    assert.equal(res.status, 200, path);
    const html = await res.text();
    assert.match(html, new RegExp(word));
    assert.match(html, /Paddle/);
  }
  const page = await (await call("/subscribe")).text();
  for (const p of ["/terms", "/privacy", "/refund"]) assert.match(page, new RegExp(`href="${p}"`));
});

test("English page for non-Chinese visitors, crawlers and AI agents", async () => {
  for (const init of [{}, { headers: { "accept-language": "en-US,en;q=0.9" } }]) {
    const html = await (await call("/subscribe", init)).text();
    assert.match(html, /<html lang="en"/);
    assert.match(html, /Unlimited Licensing/);
    assert.match(html, /USD 12 \/ year/);
    assert.doesNotMatch(html, /授權吃到飽/);
    assert.match(html, /hreflang="zh-Hant"/);
    assert.match(html, /href="\/openapi.json"/);
  }
  assert.match(await (await call("/subscribe?lang=zh", { headers: { "accept-language": "en" } })).text(), /授權吃到飽/);
  assert.match(await (await call("/subscribe?lang=en", { headers: { "accept-language": "zh-TW" } })).text(), /Unlimited Licensing/);
  assert.match(await (await call("/terms")).text(), /There is one plan: USD 12 \/ year/);
});

test("llms.txt, OpenAPI spec, robots and sitemap are public", async () => {
  const llms = await call("/llms.txt");
  assert.equal(llms.status, 200);
  assert.match(llms.headers.get("content-type"), /text\/plain/);
  const body = await llms.text();
  assert.match(body, /^# ELH Music License API/);
  assert.match(body, /USD 12 \/ year/);
  assert.match(body, /Authorization: Bearer/);
  assert.match(body, /http:\/\/127\.0\.0\.1:8799\/openapi\.json/);

  const spec = await (await call("/openapi.json")).json();
  assert.equal(spec.openapi, "3.1.0");
  assert.equal(spec.servers[0].url, `http://127.0.0.1:${PORT}`);
  for (const p of ["/v1/tracks", "/v1/tracks/{code}/license", "/v1/accounts", "/v1/licenses/{id}/verify"]) assert.ok(spec.paths[p], p);
  // every $ref resolves
  const refs = [...JSON.stringify(spec).matchAll(/"\$ref":"#\/components\/schemas\/(\w+)"/g)].map((m) => m[1]);
  for (const r of refs) assert.ok(spec.components.schemas[r], r);

  assert.match(await (await call("/robots.txt")).text(), /Sitemap: .*\/sitemap\.xml/);
  assert.match(await (await call("/sitemap.xml")).text(), /subscribe\?lang=en/);
  const root = await (await call("/", { headers: { accept: "application/json" } })).json();
  assert.match(root.openapi, /\/openapi\.json$/);
  assert.match(root.llms_txt, /\/llms\.txt$/);
});
