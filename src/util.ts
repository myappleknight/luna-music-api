export interface Env {
  DB: D1Database;
  MUSIC: R2Bucket;
  BRAND: string;
  TERMS_VERSION: string;
  DAILY_LICENSE_LIMIT: string;
  DOWNLOAD_TTL_SECONDS: string;
  DOWNLOAD_SECRET: string;
  PADDLE_WEBHOOK_SECRET?: string;
  ADMIN_TOKEN?: string;
  PADDLE_ENV?: string;
  PADDLE_CLIENT_TOKEN?: string;
  PADDLE_PRICE_ID?: string;
  PRICE_LABEL?: string;
  CONTACT_URL?: string;
}

export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

export function json(data: unknown, status = 200, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...headers },
  });
}

const enc = new TextEncoder();

export function hex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function sha256Hex(text: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", enc.encode(text)));
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ]);
}

export async function hmacHex(secret: string, message: string): Promise<string> {
  return hex(await crypto.subtle.sign("HMAC", await hmacKey(secret), enc.encode(message)));
}

/** Constant-time comparison of two hex strings. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function randomId(bytes = 16): string {
  return hex(crypto.getRandomValues(new Uint8Array(bytes)).buffer);
}

function b64url(text: string): string {
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64url(text: string): string {
  return atob(text.replace(/-/g, "+").replace(/_/g, "/"));
}

export interface DownloadClaims {
  lic: string;
  key: string; // R2 object key
  exp: number; // unix seconds
}

export async function signDownload(secret: string, claims: DownloadClaims): Promise<string> {
  const body = b64url(JSON.stringify(claims));
  return `${body}.${await hmacHex(secret, body)}`;
}

export async function verifyDownload(secret: string, token: string): Promise<DownloadClaims> {
  const [body, sig] = token.split(".");
  if (!body || !sig || !safeEqual(sig, await hmacHex(secret, body))) {
    throw new HttpError(403, "invalid_token", "Download link is invalid.");
  }
  const claims = JSON.parse(fromB64url(body)) as DownloadClaims;
  if (claims.exp < Date.now() / 1000) throw new HttpError(410, "expired", "Download link has expired.");
  return claims;
}

export function nowIso(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}
