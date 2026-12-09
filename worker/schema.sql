-- TimeBridge API schema — Postgres in production, SQLite for local runs. Safe to re-run.

-- One row per person. There are no passwords: the app creates a random
-- token on first use and the server stores only its SHA-256 hash.
CREATE TABLE IF NOT EXISTS users (
  id          TEXT PRIMARY KEY,            -- sha256(token), hex
  from_tz     TEXT NOT NULL DEFAULT 'America/Denver',
  to_tz       TEXT NOT NULL DEFAULT 'Africa/Lagos',
  from_label  TEXT NOT NULL DEFAULT 'Provo',
  to_label    TEXT NOT NULL DEFAULT 'Lagos',
  dst_alerts  INTEGER NOT NULL DEFAULT 1,
  created_at  BIGINT  NOT NULL
);

-- Browser push subscriptions (one per device that allowed notifications).
CREATE TABLE IF NOT EXISTS subscriptions (
  endpoint    TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL,
  p256dh      TEXT NOT NULL,
  auth        TEXT NOT NULL,
  device      TEXT,
  created_at  BIGINT  NOT NULL
);
CREATE INDEX IF NOT EXISTS subs_user ON subscriptions(user_id);

-- Calendar events. Manual events may repeat; feed events are stored one
-- row per occurrence. Times are wall-clock in `tz`, so a 9:00 AM Denver
-- meeting stays at 9:00 AM Denver across daylight-saving changes.
CREATE TABLE IF NOT EXISTS events (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL,
  source        TEXT NOT NULL DEFAULT 'manual',   -- 'manual' | 'feed'
  feed_id       TEXT,
  title         TEXT NOT NULL,
  start_local   TEXT NOT NULL,                    -- 'YYYY-MM-DDTHH:MM' in tz
  tz            TEXT NOT NULL,
  duration_min  INTEGER NOT NULL DEFAULT 30,
  repeat        TEXT NOT NULL DEFAULT 'none',     -- none | daily | weekdays | weekly
  remind_min    INTEGER,                          -- NULL = no reminder
  next_fire_at  BIGINT ,                          -- ms; NULL = nothing scheduled
  next_start_at BIGINT ,                          -- occurrence next_fire_at belongs to
  created_at    BIGINT  NOT NULL
);
CREATE INDEX IF NOT EXISTS events_user ON events(user_id);
CREATE INDEX IF NOT EXISTS events_due ON events(next_fire_at);
CREATE INDEX IF NOT EXISTS events_feed ON events(feed_id);

-- Subscribed calendars (Google "secret address in iCal format", Outlook, iCloud).
CREATE TABLE IF NOT EXISTS feeds (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL,
  name        TEXT NOT NULL,
  url         TEXT NOT NULL,
  remind_min  INTEGER DEFAULT 15,
  last_sync   BIGINT ,
  last_error  TEXT,
  event_count INTEGER NOT NULL DEFAULT 0,
  created_at  BIGINT  NOT NULL
);
CREATE INDEX IF NOT EXISTS feeds_user ON feeds(user_id);

-- Read-only calendar links ("Subscribe in Apple Calendar"). Separate from the
-- sync code, which can edit: this one only lets a calendar app read events.
CREATE TABLE IF NOT EXISTS cal_links (
  user_id     TEXT PRIMARY KEY,
  token       TEXT NOT NULL UNIQUE,
  created_at  BIGINT  NOT NULL
);

-- One-off notifications already sent (clock-change alerts), for de-duplication.
CREATE TABLE IF NOT EXISTS sent_log (
  key      TEXT PRIMARY KEY,
  sent_at  BIGINT  NOT NULL
);
