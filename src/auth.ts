import { Env, HttpError, randomId, sha256Hex, nowIso } from "./util";

export interface Account {
  id: string;
  email: string;
  api_key_prefix: string;
  status: string;
  current_period_end: string | null;
  youtube_channel_id: string | null;
  created_at: string;
}

const ACCOUNT_COLUMNS = "id, email, api_key_prefix, status, current_period_end, youtube_channel_id, created_at";

export function newApiKey(): string {
  return `elh_live_${randomId(20)}`;
}

export async function createAccount(env: Env, email: string): Promise<{ account: Account; apiKey: string }> {
  const normalized = email.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(normalized) || normalized.length > 254) {
    throw new HttpError(400, "invalid_email", "A valid email is required.");
  }
  const existing = await env.DB.prepare("SELECT id FROM accounts WHERE email = ?").bind(normalized).first();
  if (existing) throw new HttpError(409, "email_taken", "This email already has an account.");

  const apiKey = newApiKey();
  const id = `acc_${randomId(8)}`;
  await env.DB.prepare(
    "INSERT INTO accounts (id, email, api_key_hash, api_key_prefix) VALUES (?, ?, ?, ?)",
  )
    .bind(id, normalized, await sha256Hex(apiKey), apiKey.slice(0, 13))
    .run();
  const account = await env.DB.prepare(`SELECT ${ACCOUNT_COLUMNS} FROM accounts WHERE id = ?`)
    .bind(id)
    .first<Account>();
  return { account: account!, apiKey };
}

export async function authenticate(env: Env, request: Request): Promise<Account> {
  const header = request.headers.get("authorization") ?? "";
  const key = header.startsWith("Bearer ") ? header.slice(7).trim() : request.headers.get("x-api-key")?.trim();
  if (!key) throw new HttpError(401, "missing_api_key", "Send your API key as 'Authorization: Bearer <key>'.");
  const account = await env.DB.prepare(`SELECT ${ACCOUNT_COLUMNS} FROM accounts WHERE api_key_hash = ?`)
    .bind(await sha256Hex(key))
    .first<Account>();
  if (!account) throw new HttpError(401, "invalid_api_key", "API key is not valid.");
  return account;
}

/** A subscriber may take new licenses while active, or until the end of a paid period after cancelling. */
export function canLicense(account: Account): boolean {
  if (account.status === "active") return true;
  if (account.status === "canceled" && account.current_period_end) {
    return account.current_period_end > nowIso();
  }
  return false;
}

export async function rotateKey(env: Env, account: Account): Promise<string> {
  const apiKey = newApiKey();
  await env.DB.prepare("UPDATE accounts SET api_key_hash = ?, api_key_prefix = ? WHERE id = ?")
    .bind(await sha256Hex(apiKey), apiKey.slice(0, 13), account.id)
    .run();
  return apiKey;
}
