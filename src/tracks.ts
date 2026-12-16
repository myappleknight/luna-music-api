import { Env, HttpError, nowIso } from "./util";

export interface TrackRow {
  code: string;
  title_zh: string;
  title_en: string;
  artist: string;
  bpm: number | null;
  musical_key: string | null;
  energy: number | null;
  length_sec: number | null;
  duration_class: string | null;
  primary_context: string | null;
  theme: string | null;
  moods: string;
  instruments: string;
  usage: string;
  tags: string;
  keywords: string;
  ai_generated: number;
  wav_key: string;
  preview_key: string;
  publish_at: string;
}

const list = (s: string) =>
  s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

export function present(row: TrackRow, baseUrl: string) {
  return {
    code: row.code,
    title: { zh: row.title_zh, en: row.title_en },
    artist: row.artist,
    bpm: row.bpm,
    key: row.musical_key,
    energy: row.energy,
    length_sec: row.length_sec,
    duration_class: row.duration_class,
    context: row.primary_context,
    theme: row.theme,
    moods: list(row.moods),
    instruments: list(row.instruments),
    usage: list(row.usage),
    tags: list(row.tags),
    ai_generated: row.ai_generated === 1,
    published_at: row.publish_at,
    preview_url: `${baseUrl}/v1/tracks/${encodeURIComponent(row.code)}/preview`,
  };
}

const VISIBLE = "status = 'active' AND publish_at <= ?";

export async function getTrack(env: Env, code: string): Promise<TrackRow> {
  const row = await env.DB.prepare(`SELECT * FROM tracks WHERE code = ? AND ${VISIBLE}`)
    .bind(code, nowIso())
    .first<TrackRow>();
  if (!row) throw new HttpError(404, "track_not_found", `Track ${code} not found.`);
  return row;
}

export async function searchTracks(env: Env, url: URL) {
  const p = url.searchParams;
  const where: string[] = [VISIBLE];
  const args: unknown[] = [nowIso()];

  const like = (column: string, value: string | null) => {
    if (!value) return;
    where.push(`(',' || lower(replace(${column}, ', ', ',')) || ',') LIKE ?`);
    args.push(`%,${value.toLowerCase()},%`);
  };

  const context = p.get("context");
  if (context) {
    where.push("lower(primary_context) = ?");
    args.push(context.toLowerCase());
  }
  const theme = p.get("theme");
  if (theme) {
    where.push("lower(theme) = ?");
    args.push(theme.toLowerCase());
  }
  like("moods", p.get("mood"));
  like("instruments", p.get("instrument"));
  like("usage", p.get("usage"));
  like("tags", p.get("tag"));

  const key = p.get("key");
  if (key) {
    where.push("upper(musical_key) = ?");
    args.push(key.toUpperCase());
  }
  for (const [param, sql] of [
    ["bpm_min", "bpm >= ?"],
    ["bpm_max", "bpm <= ?"],
    ["energy_min", "energy >= ?"],
    ["energy_max", "energy <= ?"],
    ["length_min", "length_sec >= ?"],
    ["length_max", "length_sec <= ?"],
  ] as const) {
    const v = p.get(param);
    if (v !== null) {
      const n = Number(v);
      if (!Number.isFinite(n)) throw new HttpError(400, "invalid_param", `${param} must be a number.`);
      where.push(sql);
      args.push(n);
    }
  }
  const since = p.get("since");
  if (since) {
    if (!/^\d{4}-\d{2}-\d{2}/.test(since)) throw new HttpError(400, "invalid_param", "since must be YYYY-MM-DD.");
    where.push("publish_at >= ?");
    args.push(since);
  }
  const q = p.get("q");
  if (q) {
    where.push("(title_zh LIKE ? OR title_en LIKE ? OR keywords LIKE ? OR tags LIKE ? OR code LIKE ?)");
    const pat = `%${q}%`;
    args.push(pat, pat, pat, pat, pat);
  }

  const limit = Math.min(Math.max(Number(p.get("limit") ?? 50) || 50, 1), 200);
  const offset = Math.max(Number(p.get("offset") ?? 0) || 0, 0);
  const order = p.get("sort") === "newest" ? "publish_at DESC, code DESC" : "code ASC";

  const whereSql = where.join(" AND ");
  const total = await env.DB.prepare(`SELECT COUNT(*) AS n FROM tracks WHERE ${whereSql}`)
    .bind(...args)
    .first<{ n: number }>();
  const { results } = await env.DB.prepare(
    `SELECT * FROM tracks WHERE ${whereSql} ORDER BY ${order} LIMIT ? OFFSET ?`,
  )
    .bind(...args, limit, offset)
    .all<TrackRow>();
  return { total: total?.n ?? 0, limit, offset, rows: results };
}

export async function facets(env: Env) {
  const now = nowIso();
  const q = (col: string) =>
    env.DB.prepare(
      `SELECT ${col} AS value, COUNT(*) AS count FROM tracks WHERE ${VISIBLE} AND ${col} IS NOT NULL AND ${col} != '' GROUP BY ${col} ORDER BY count DESC`,
    )
      .bind(now)
      .all<{ value: string; count: number }>();
  const [contexts, themes, keys] = await Promise.all([q("primary_context"), q("theme"), q("musical_key")]);
  return { contexts: contexts.results, themes: themes.results, keys: keys.results };
}
