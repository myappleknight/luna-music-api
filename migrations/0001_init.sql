-- ELH Music API v4 schema
CREATE TABLE tracks (
  code            TEXT PRIMARY KEY,           -- e.g. NM-RLX-001
  title_zh        TEXT NOT NULL DEFAULT '',
  title_en        TEXT NOT NULL DEFAULT '',
  artist          TEXT NOT NULL DEFAULT 'ELH',
  bpm             INTEGER,
  musical_key     TEXT,                       -- Camelot, e.g. 8B
  energy          INTEGER,                    -- 1-5
  length_sec      INTEGER,
  duration_class  TEXT,
  primary_context TEXT,                       -- Study / Meditation / Sleep ...
  theme           TEXT,                       -- weekly theme from the year plan
  moods           TEXT NOT NULL DEFAULT '',   -- comma separated
  instruments     TEXT NOT NULL DEFAULT '',
  usage           TEXT NOT NULL DEFAULT '',
  tags            TEXT NOT NULL DEFAULT '',
  keywords        TEXT NOT NULL DEFAULT '',
  ai_generated    INTEGER NOT NULL DEFAULT 1, -- created with a paid Suno plan
  wav_key         TEXT NOT NULL,              -- R2 object key (private bucket)
  preview_key     TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'active',  -- active / hidden
  publish_at      TEXT NOT NULL,              -- ISO date; hidden from the API until then
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX tracks_publish ON tracks(status, publish_at);
CREATE INDEX tracks_context ON tracks(primary_context);

CREATE TABLE accounts (
  id                     TEXT PRIMARY KEY,
  email                  TEXT NOT NULL UNIQUE,
  api_key_hash           TEXT NOT NULL UNIQUE,  -- SHA-256 hex; the key itself is never stored
  api_key_prefix         TEXT NOT NULL,
  status                 TEXT NOT NULL DEFAULT 'inactive', -- inactive / active / past_due / canceled
  provider               TEXT,
  provider_customer_id   TEXT,
  provider_subscription_id TEXT,
  current_period_end     TEXT,
  youtube_channel_id     TEXT,
  created_at             TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);

CREATE TABLE licenses (
  id            TEXT PRIMARY KEY,               -- ELH-LIC-XXXXXXXXXXXX
  account_id    TEXT NOT NULL REFERENCES accounts(id),
  track_code    TEXT NOT NULL REFERENCES tracks(code),
  project       TEXT NOT NULL DEFAULT '',
  terms_version TEXT NOT NULL,
  issued_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX licenses_account ON licenses(account_id, issued_at);

CREATE TABLE webhook_events (
  id          TEXT PRIMARY KEY,
  provider    TEXT NOT NULL,
  received_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
