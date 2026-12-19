import { Env, HttpError, hmacHex, safeEqual } from "./util";

/**
 * Paddle Billing webhooks.
 * Header: Paddle-Signature: ts=<unix>;h1=<hex hmac-sha256 of "<ts>:<raw body>">
 * The checkout must pass customData: { account_id } so the subscription maps to an account.
 */
export async function verifyPaddleSignature(secret: string, header: string | null, rawBody: string, maxAgeSec = 300) {
  if (!header) throw new HttpError(401, "missing_signature", "Missing Paddle-Signature header.");
  const parts = Object.fromEntries(
    header.split(";").map((kv) => {
      const i = kv.indexOf("=");
      return [kv.slice(0, i).trim(), kv.slice(i + 1).trim()];
    }),
  );
  const ts = Number(parts.ts);
  if (!parts.ts || !parts.h1 || !Number.isFinite(ts)) throw new HttpError(401, "bad_signature", "Malformed signature.");
  if (Math.abs(Date.now() / 1000 - ts) > maxAgeSec) throw new HttpError(401, "stale_signature", "Signature too old.");
  const expected = await hmacHex(secret, `${parts.ts}:${rawBody}`);
  if (!safeEqual(expected, parts.h1)) throw new HttpError(401, "bad_signature", "Signature mismatch.");
}

interface PaddleEvent {
  event_id: string;
  event_type: string;
  data: {
    id: string;
    status?: string;
    customer_id?: string;
    custom_data?: { account_id?: string } | null;
    current_billing_period?: { ends_at?: string } | null;
    canceled_at?: string | null;
  };
}

const STATUS_MAP: Record<string, string> = {
  active: "active",
  trialing: "active",
  past_due: "past_due",
  paused: "canceled",
  canceled: "canceled",
};

export async function handlePaddleWebhook(env: Env, request: Request): Promise<{ handled: boolean; reason?: string }> {
  if (!env.PADDLE_WEBHOOK_SECRET) throw new HttpError(503, "not_configured", "Paddle is not configured.");
  const raw = await request.text();
  await verifyPaddleSignature(env.PADDLE_WEBHOOK_SECRET, request.headers.get("paddle-signature"), raw);
  const event = JSON.parse(raw) as PaddleEvent;

  const seen = await env.DB.prepare("INSERT OR IGNORE INTO webhook_events (id, provider) VALUES (?, 'paddle')")
    .bind(event.event_id)
    .run();
  if (!seen.meta.changes) return { handled: false, reason: "duplicate" };

  if (!event.event_type.startsWith("subscription.")) return { handled: false, reason: "ignored_event" };
  const sub = event.data;
  const status = STATUS_MAP[sub.status ?? ""];
  if (!status) return { handled: false, reason: `unknown_status:${sub.status}` };

  const iso = (t?: string | null) => (t ? new Date(t).toISOString().replace(/\.\d{3}Z$/, "Z") : null);
  // An immediate cancel arrives with no billing period, so access must end at canceled_at, not the old period end.
  const endsAt =
    iso(sub.current_billing_period?.ends_at) ??
    (status === "canceled" ? iso(sub.canceled_at) ?? new Date().toISOString().replace(/\.\d{3}Z$/, "Z") : null);
  const accountId = sub.custom_data?.account_id;
  const result = accountId
    ? await env.DB.prepare(
        `UPDATE accounts SET status = ?, provider = 'paddle', provider_customer_id = ?, provider_subscription_id = ?,
           current_period_end = COALESCE(?, current_period_end) WHERE id = ?`,
      )
        .bind(status, sub.customer_id ?? null, sub.id, endsAt, accountId)
        .run()
    : await env.DB.prepare(
        `UPDATE accounts SET status = ?, current_period_end = COALESCE(?, current_period_end)
          WHERE provider = 'paddle' AND provider_subscription_id = ?`,
      )
        .bind(status, endsAt, sub.id)
        .run();
  return result.meta.changes ? { handled: true } : { handled: false, reason: "account_not_found" };
}
