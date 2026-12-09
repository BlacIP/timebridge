// TimeBridge API — calendar, reminders, clock-change alerts and calendar
// subscriptions for the TimeBridge PWA. Written against standard web APIs
// (Request/Response, fetch, WebCrypto) and a D1-style database interface;
// server/node.js runs it on Node with Postgres or SQLite and calls
// `scheduled` every minute to send whatever is due.
import { sendPush, b64urlEncode } from './webpush.js';
import {
  TZ, abbr, REPEATS, isValidZone, parseLocal, occurrences, nextReminder, nextGapChange, gapPhrase, gapSpan,
} from './schedule.js';
import { normalizeFeedUrl, fetchFeed, parseFeed, UserError } from './feeds.js';
import { icsResponse, calendarFeed } from './ics-export.js';

const MIN = 60000;
const DAY = 24 * 60 * MIN;
const LIMITS = { events: 300, feeds: 5, subscriptions: 10, feedEvents: 500, rangeDays: 62 };
const FEED_WINDOW = { pastMs: DAY, futureMs: 45 * DAY };
const FEED_REFRESH_MS = 15 * MIN;
const STALE_MS = 10 * MIN; // a reminder this late (e.g. after an outage) is skipped, not sent

/* ---------- HTTP plumbing ---------- */

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function corsHeaders(req, env) {
  const origin = req.headers.get('Origin');
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!origin || !allowed.includes(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});

async function body(req) {
  try { return await req.json(); } catch { throw new HttpError(400, 'Expected a JSON body.'); }
}

async function sha256Hex(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// The app makes its own random 256-bit token; we store only its hash, and
// create the user row the first time a token is seen.
async function authenticate(req, env) {
  const m = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.headers.get('Authorization') || '');
  if (!m) throw new HttpError(401, 'Missing or malformed token.');
  const id = await sha256Hex(m[1]);
  await env.DB.prepare('INSERT INTO users (id, created_at) VALUES (?, ?) ON CONFLICT (id) DO NOTHING').bind(id, Date.now()).run();
  return env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first();
}

const vapidFrom = (env) => ({
  publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: env.VAPID_SUBJECT,
});

/* ---------- Validation ---------- */

const REMIND_CHOICES = [0, 5, 10, 15, 30, 60, 120, 1440];

function cleanEvent(input, base = {}) {
  const e = { ...base };
  if ('title' in input) {
    e.title = String(input.title || '').trim().slice(0, 120);
    if (!e.title) throw new HttpError(400, 'Give the event a title.');
  }
  if ('start_local' in input) {
    if (!parseLocal(input.start_local)) throw new HttpError(400, 'Start must look like 2026-12-09T09:00.');
    e.start_local = input.start_local;
  }
  if ('tz' in input) {
    if (!isValidZone(input.tz)) throw new HttpError(400, 'Unknown time zone.');
    e.tz = input.tz;
  }
  if ('repeat' in input) {
    if (!REPEATS.includes(input.repeat)) throw new HttpError(400, 'Unknown repeat rule.');
    e.repeat = input.repeat;
  }
  if ('remind_min' in input) {
    const r = input.remind_min;
    if (r !== null && !REMIND_CHOICES.includes(r)) throw new HttpError(400, 'Unsupported reminder time.');
    e.remind_min = r;
  }
  if ('duration_min' in input) {
    const d = Number(input.duration_min);
    if (!Number.isInteger(d) || d < 0 || d > 1440) throw new HttpError(400, 'Duration must be 0–1440 minutes.');
    e.duration_min = d;
  }
  for (const k of ['title', 'start_local', 'tz']) if (!e[k]) throw new HttpError(400, `Missing ${k}.`);
  e.repeat ??= 'none';
  e.duration_min ??= 30;
  if (e.remind_min === undefined) e.remind_min = 15;
  return e;
}

/* ---------- Events ---------- */

function publicEvent(ev, feedNames) {
  return {
    id: ev.id, source: ev.source, feed_id: ev.feed_id, feed_name: ev.feed_id ? feedNames.get(ev.feed_id) || 'Calendar' : null,
    title: ev.title, start_local: ev.start_local, tz: ev.tz, duration_min: ev.duration_min,
    repeat: ev.repeat, remind_min: ev.remind_min, next_fire_at: ev.next_fire_at,
  };
}

async function listOccurrences(env, user, url) {
  const start = Number(url.searchParams.get('start'));
  const end = Number(url.searchParams.get('end'));
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) throw new HttpError(400, 'Need start and end (ms).');
  if (end - start > LIMITS.rangeDays * DAY) throw new HttpError(400, 'Range too long.');
  const [{ results: events }, { results: feeds }] = await env.DB.batch([
    env.DB.prepare('SELECT * FROM events WHERE user_id = ?').bind(user.id),
    env.DB.prepare('SELECT id, name FROM feeds WHERE user_id = ?').bind(user.id),
  ]);
  const feedNames = new Map(feeds.map((f) => [f.id, f.name]));
  const items = [];
  for (const ev of events) {
    for (const at of occurrences(ev, start, end, 200)) items.push({ ...publicEvent(ev, feedNames), at });
  }
  items.sort((a, b) => a.at - b.at);
  return json({ items });
}

async function saveEvent(env, user, input, id) {
  const now = Date.now();
  let ev;
  if (id) {
    const existing = await env.DB.prepare('SELECT * FROM events WHERE id = ? AND user_id = ?').bind(id, user.id).first();
    if (!existing) throw new HttpError(404, 'No such event.');
    if (existing.source !== 'manual') throw new HttpError(400, 'Subscribed events are read-only — change them in the source calendar.');
    ev = cleanEvent(input, existing);
  } else {
    const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM events WHERE user_id = ? AND source = 'manual'").bind(user.id).first();
    if (n >= LIMITS.events) throw new HttpError(400, `You can keep up to ${LIMITS.events} events.`);
    ev = cleanEvent(input, { id: crypto.randomUUID(), user_id: user.id, source: 'manual', created_at: now });
  }
  const next = nextReminder(ev, now);
  ev.next_fire_at = next.fireAt;
  ev.next_start_at = next.startAt;
  await env.DB.prepare(`INSERT INTO events
      (id, user_id, source, feed_id, title, start_local, tz, duration_min, repeat, remind_min, next_fire_at, next_start_at, created_at)
      VALUES (?, ?, 'manual', NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET title = excluded.title, start_local = excluded.start_local, tz = excluded.tz,
        duration_min = excluded.duration_min, repeat = excluded.repeat, remind_min = excluded.remind_min,
        next_fire_at = excluded.next_fire_at, next_start_at = excluded.next_start_at`)
    .bind(ev.id, user.id, ev.title, ev.start_local, ev.tz, ev.duration_min, ev.repeat, ev.remind_min,
      ev.next_fire_at, ev.next_start_at, ev.created_at)
    .run();
  return json({ event: publicEvent(ev, new Map()) }, id ? 200 : 201);
}

/* ---------- Feeds ---------- */

const feedHost = (url) => { try { return new URL(url).host; } catch { return ''; } };

function publicFeed(f) {
  // The URL is a secret (anyone holding it can read the calendar): never echo it back.
  return {
    id: f.id, name: f.name, host: feedHost(f.url), remind_min: f.remind_min,
    last_sync: f.last_sync, last_error: f.last_error, event_count: f.event_count,
  };
}

async function syncFeed(env, feed, now = Date.now()) {
  let occ;
  try {
    occ = parseFeed(await fetchFeed(feed.url), now - FEED_WINDOW.pastMs, now + FEED_WINDOW.futureMs, LIMITS.feedEvents);
  } catch (err) {
    const message = err instanceof UserError ? err.message : 'Couldn’t read that calendar.';
    if (!(err instanceof UserError)) console.error('feed sync', feed.id, err);
    await env.DB.prepare('UPDATE feeds SET last_sync = ?, last_error = ? WHERE id = ?').bind(now, message, feed.id).run();
    return { ok: false, error: message };
  }
  const stmts = [env.DB.prepare('DELETE FROM events WHERE feed_id = ?').bind(feed.id)];
  for (const o of occ) {
    const ev = { start_local: o.start_local, tz: o.tz, repeat: 'none', remind_min: feed.remind_min };
    const next = nextReminder(ev, now);
    stmts.push(env.DB.prepare(`INSERT INTO events
        (id, user_id, source, feed_id, title, start_local, tz, duration_min, repeat, remind_min, next_fire_at, next_start_at, created_at)
        VALUES (?, ?, 'feed', ?, ?, ?, ?, ?, 'none', ?, ?, ?, ?)`)
      .bind(crypto.randomUUID(), feed.user_id, feed.id, o.title, o.start_local, o.tz, o.duration_min,
        feed.remind_min, next.fireAt, next.startAt, now));
  }
  stmts.push(env.DB.prepare('UPDATE feeds SET last_sync = ?, last_error = NULL, event_count = ? WHERE id = ?')
    .bind(now, occ.length, feed.id));
  await env.DB.batch(stmts);
  return { ok: true, count: occ.length };
}

async function addFeed(env, user, input) {
  const url = normalizeFeedUrl(input.url, { allowHttp: env.DEV_ALLOW_HTTP === '1' });
  const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM feeds WHERE user_id = ?').bind(user.id).first();
  if (n >= LIMITS.feeds) throw new HttpError(400, `You can subscribe to up to ${LIMITS.feeds} calendars.`);
  const remind = input.remind_min === null ? null : Number(input.remind_min ?? 15);
  if (remind !== null && !REMIND_CHOICES.includes(remind)) throw new HttpError(400, 'Unsupported reminder time.');
  // Validate before saving, so a bad link gives an error instead of an empty calendar.
  const now = Date.now();
  parseFeed(await fetchFeed(url), now - FEED_WINDOW.pastMs, now + FEED_WINDOW.futureMs, 1);
  const feed = {
    id: crypto.randomUUID(), user_id: user.id,
    name: String(input.name || '').trim().slice(0, 60) || 'Google Calendar',
    url, remind_min: remind, created_at: now,
  };
  await env.DB.prepare('INSERT INTO feeds (id, user_id, name, url, remind_min, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(feed.id, user.id, feed.name, url, remind, now).run();
  await syncFeed(env, feed, now);
  const saved = await env.DB.prepare('SELECT * FROM feeds WHERE id = ?').bind(feed.id).first();
  return json({ feed: publicFeed(saved) }, 201);
}

/* ---------- Notifications ---------- */

async function pushToUser(env, userId, payload, opts) {
  const { results: subs } = await env.DB.prepare('SELECT * FROM subscriptions WHERE user_id = ?').bind(userId).all();
  let sent = 0, failed = 0;
  await Promise.all(subs.map(async (s) => {
    try {
      const r = await sendPush(s, payload, vapidFrom(env), opts);
      if (r.ok) { sent++; return; }
      failed++;
      if (r.gone) await env.DB.prepare('DELETE FROM subscriptions WHERE endpoint = ?').bind(s.endpoint).run();
      else console.warn('push rejected', r.status, new URL(s.endpoint).host);
    } catch (err) {
      failed++;
      console.error('push error', err);
    }
  }));
  return { sent, failed, devices: subs.length };
}

function leadPhrase(min) {
  if (!min) return 'Starting now';
  if (min < 60) return `In ${min} min`;
  if (min < 1440) return `In ${min / 60} hour${min === 60 ? '' : 's'}`;
  return 'Tomorrow';
}

function bothZones(user, at) {
  const d = new Date(at);
  const one = (tz, label) => `${TZ.formatTime(tz, d)} ${abbr(tz, d)} ${label}`;
  return user.from_tz === user.to_tz
    ? one(user.from_tz, user.from_label)
    : `${one(user.from_tz, user.from_label)} = ${one(user.to_tz, user.to_label)}`;
}

function reminderPayload(ev, user) {
  return {
    title: ev.title,
    body: `${leadPhrase(ev.remind_min)} · ${bothZones(user, ev.next_start_at)}`,
    tag: `ev-${ev.id}-${ev.next_start_at}`,
    url: `/calendar?at=${ev.next_start_at}`,
  };
}

async function sendDueReminders(env, now) {
  const { results } = await env.DB.prepare(`
      SELECT e.*, u.from_tz, u.to_tz, u.from_label, u.to_label
      FROM events e JOIN users u ON u.id = e.user_id
      WHERE e.next_fire_at IS NOT NULL AND e.next_fire_at <= ?
      ORDER BY e.next_fire_at LIMIT 200`).bind(now).all();
  for (const ev of results) {
    const fresh = now - ev.next_fire_at <= STALE_MS;
    if (fresh) await pushToUser(env, ev.user_id, reminderPayload(ev, ev), { ttl: 15 * 60 });
    // After an outage, jump straight to the next future reminder.
    const next = nextReminder(ev, fresh ? ev.next_fire_at : now);
    await env.DB.prepare('UPDATE events SET next_fire_at = ?, next_start_at = ? WHERE id = ?')
      .bind(next.fireAt, next.startAt, ev.id).run();
  }
  return results.length;
}

// "Clocks change in Provo on Sun, Mar 8" — sent once, three days ahead.
async function clockChangeAlert(env, user, now) {
  const change = nextGapChange(user.from_tz, user.to_tz, now, 3 * DAY);
  if (!change) return false;
  const key = `dst:${user.id}:${change.at}`;
  const ins = await env.DB.prepare('INSERT INTO sent_log (key, sent_at) VALUES (?, ?) ON CONFLICT (key) DO NOTHING').bind(key, now).run();
  if (!ins.meta.changes) return false;

  const changedLabel = change.zone === user.from_tz ? user.from_label : user.to_label;
  const when = TZ.formatDate(change.zone, new Date(change.at));
  const lines = [`${user.to_label} will be ${gapPhrase(change.afterMin)} ${user.from_label}, instead of ${change.beforeMin ? gapSpan(change.beforeMin) : 'level'}.`];

  // Show how the person's own repeating meetings move.
  const { results: recurring } = await env.DB.prepare(
    "SELECT * FROM events WHERE user_id = ? AND source = 'manual' AND repeat != 'none' LIMIT 20").bind(user.id).all();
  for (const ev of recurring) {
    const other = ev.tz === user.to_tz ? user.from_tz : user.to_tz;
    if (other === ev.tz) continue;
    const before = occurrences(ev, change.at - 8 * DAY, change.at).pop();
    const [after] = occurrences(ev, change.at, change.at + 8 * DAY, 1);
    if (before == null || after == null) continue;
    const b = TZ.formatTime(other, new Date(before)), a = TZ.formatTime(other, new Date(after));
    if (b !== a) lines.push(`${ev.title}: ${b} → ${a} ${abbr(other, new Date(after))}`);
    if (lines.length >= 4) break;
  }

  await pushToUser(env, user.id, {
    title: `Clocks change in ${changedLabel} on ${when}`,
    body: lines.join('\n'),
    tag: `dst-${change.at}`,
    url: '/calendar',
  }, { ttl: DAY, urgency: 'normal' });
  return true;
}

async function runPeriodic(env, now) {
  const { results: feeds } = await env.DB.prepare(
    'SELECT * FROM feeds WHERE last_sync IS NULL OR last_sync < ? ORDER BY last_sync IS NOT NULL, last_sync LIMIT 10')
    .bind(now - FEED_REFRESH_MS + MIN).all();
  for (const f of feeds) await syncFeed(env, f, now);

  const { results: users } = await env.DB.prepare(`
      SELECT * FROM users WHERE dst_alerts = 1
      AND id IN (SELECT DISTINCT user_id FROM subscriptions)`).all();
  for (const u of users) await clockChangeAlert(env, u, now);

  await env.DB.prepare('DELETE FROM sent_log WHERE sent_at < ?').bind(now - 30 * DAY).run();
}

/* ---------- Calendar subscription (webcal) ---------- */

// Events made in TimeBridge (not the ones from subscribed Google calendars,
// which are already in that calendar) for a calendar app to subscribe to.
async function subscriptionFeed(env, token) {
  const link = await env.DB.prepare('SELECT user_id FROM cal_links WHERE token = ?').bind(token).first();
  if (!link) return new Response('This calendar link was turned off or replaced.', { status: 404 });
  const user = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(link.user_id).first();
  const { results } = await env.DB.prepare(
    "SELECT * FROM events WHERE user_id = ? AND source = 'manual' ORDER BY start_local LIMIT ?",
  ).bind(link.user_id, LIMITS.events).all();
  return calendarFeed(results, (ms) => bothZones(user, ms));
}

/* ---------- Router ---------- */

async function route(req, env, url) {
  const p = url.pathname.replace(/\/+$/, '');
  const m = req.method;

  if (p === '/api/health') return json({ ok: true });
  if (p === '/api/vapid' && m === 'GET') return json({ publicKey: env.VAPID_PUBLIC_KEY || null });
  if (p === '/ics' && m === 'GET') return icsResponse(url);
  const cal = /^\/cal\/([A-Za-z0-9_-]{43})\.ics$/.exec(p);
  if (cal && (m === 'GET' || m === 'HEAD')) return subscriptionFeed(env, cal[1]);
  if (p.startsWith('/cal/')) return new Response('Not found', { status: 404 });

  const user = await authenticate(req, env);

  if (p === '/api/me' && m === 'GET') {
    const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM subscriptions WHERE user_id = ?').bind(user.id).first();
    const { id: _, ...settings } = user;
    return json({ settings, devices: n });
  }
  if (p === '/api/me' && m === 'PUT') {
    const b = await body(req);
    const next = { ...user };
    for (const k of ['from_tz', 'to_tz']) if (k in b) {
      if (!isValidZone(b[k])) throw new HttpError(400, 'Unknown time zone.');
      next[k] = b[k];
    }
    for (const k of ['from_label', 'to_label']) if (k in b) next[k] = String(b[k] || '').slice(0, 40) || next[k];
    if ('dst_alerts' in b) next.dst_alerts = b.dst_alerts ? 1 : 0;
    await env.DB.prepare('UPDATE users SET from_tz = ?, to_tz = ?, from_label = ?, to_label = ?, dst_alerts = ? WHERE id = ?')
      .bind(next.from_tz, next.to_tz, next.from_label, next.to_label, next.dst_alerts, user.id).run();
    return json({ ok: true });
  }

  if (p === '/api/subscriptions' && m === 'POST') {
    const b = await body(req);
    const { endpoint, keys = {} } = b.subscription || {};
    const httpOk = env.DEV_ALLOW_HTTP === '1' && /^http:\/\/localhost[:/]/.test(endpoint || '');
    if ((!/^https:\/\//.test(endpoint || '') && !httpOk) || !keys.p256dh || !keys.auth) throw new HttpError(400, 'Invalid push subscription.');
    const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM subscriptions WHERE user_id = ? AND endpoint != ?').bind(user.id, endpoint).first();
    if (n >= LIMITS.subscriptions) throw new HttpError(400, 'Too many devices — turn notifications off on one first.');
    await env.DB.prepare(`INSERT INTO subscriptions (endpoint, user_id, p256dh, auth, device, created_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh,
        auth = excluded.auth, device = excluded.device, created_at = excluded.created_at`)
      .bind(endpoint, user.id, keys.p256dh, keys.auth, String(b.device || '').slice(0, 60), Date.now()).run();
    return json({ ok: true }, 201);
  }
  if (p === '/api/subscriptions' && m === 'DELETE') {
    const b = await body(req);
    await env.DB.prepare('DELETE FROM subscriptions WHERE endpoint = ? AND user_id = ?').bind(b.endpoint || '', user.id).run();
    return json({ ok: true });
  }
  if (p === '/api/test-push' && m === 'POST') {
    const now = Date.now();
    const r = await pushToUser(env, user.id, {
      title: 'TimeBridge notifications are on',
      body: `Right now: ${bothZones(user, now)}`,
      tag: 'test', url: './',
    }, { ttl: 300 });
    return json(r);
  }

  if (p === '/api/calendar-link' && m === 'GET') {
    const row = await env.DB.prepare('SELECT token FROM cal_links WHERE user_id = ?').bind(user.id).first();
    return json({ token: row ? row.token : null });
  }
  if (p === '/api/calendar-link' && m === 'POST') {
    // Creates the link, or with { reset: true } replaces it so the old one stops working.
    const b = await body(req).catch(() => ({}));
    const row = await env.DB.prepare('SELECT token FROM cal_links WHERE user_id = ?').bind(user.id).first();
    if (row && !b.reset) return json({ token: row.token });
    const token = b64urlEncode(crypto.getRandomValues(new Uint8Array(32)));
    await env.DB.prepare(`INSERT INTO cal_links (user_id, token, created_at) VALUES (?, ?, ?)
      ON CONFLICT (user_id) DO UPDATE SET token = excluded.token, created_at = excluded.created_at`)
      .bind(user.id, token, Date.now()).run();
    return json({ token }, 201);
  }
  if (p === '/api/calendar-link' && m === 'DELETE') {
    await env.DB.prepare('DELETE FROM cal_links WHERE user_id = ?').bind(user.id).run();
    return json({ ok: true });
  }

  if (p === '/api/events' && m === 'GET') return listOccurrences(env, user, url);
  if (p === '/api/events' && m === 'POST') return saveEvent(env, user, await body(req));
  const ev = /^\/api\/events\/([\w-]+)$/.exec(p);
  if (ev && m === 'PUT') return saveEvent(env, user, await body(req), ev[1]);
  if (ev && m === 'DELETE') {
    await env.DB.prepare("DELETE FROM events WHERE id = ? AND user_id = ? AND source = 'manual'").bind(ev[1], user.id).run();
    return json({ ok: true });
  }

  if (p === '/api/feeds' && m === 'GET') {
    const { results } = await env.DB.prepare('SELECT * FROM feeds WHERE user_id = ? ORDER BY created_at').bind(user.id).all();
    return json({ feeds: results.map(publicFeed) });
  }
  if (p === '/api/feeds' && m === 'POST') return addFeed(env, user, await body(req));
  const fd = /^\/api\/feeds\/([\w-]+)(\/sync)?$/.exec(p);
  if (fd) {
    const feed = await env.DB.prepare('SELECT * FROM feeds WHERE id = ? AND user_id = ?').bind(fd[1], user.id).first();
    if (!feed) throw new HttpError(404, 'No such calendar.');
    if (fd[2] && m === 'POST') {
      if (feed.last_sync && Date.now() - feed.last_sync < 30000) return json({ feed: publicFeed(feed) });
      await syncFeed(env, feed);
    } else if (m === 'PUT') {
      const b = await body(req);
      if ('remind_min' in b) {
        if (b.remind_min !== null && !REMIND_CHOICES.includes(b.remind_min)) throw new HttpError(400, 'Unsupported reminder time.');
        feed.remind_min = b.remind_min;
      }
      if ('name' in b) feed.name = String(b.name || '').trim().slice(0, 60) || feed.name;
      await env.DB.prepare('UPDATE feeds SET name = ?, remind_min = ? WHERE id = ?').bind(feed.name, feed.remind_min, feed.id).run();
      await syncFeed(env, feed);
    } else if (m === 'DELETE') {
      await env.DB.batch([
        env.DB.prepare('DELETE FROM events WHERE feed_id = ?').bind(feed.id),
        env.DB.prepare('DELETE FROM feeds WHERE id = ?').bind(feed.id),
      ]);
      return json({ ok: true });
    } else {
      throw new HttpError(405, 'Method not allowed.');
    }
    return json({ feed: publicFeed(await env.DB.prepare('SELECT * FROM feeds WHERE id = ?').bind(feed.id).first()) });
  }

  throw new HttpError(404, 'Not found.');
}

export default {
  async fetch(req, env) {
    const cors = corsHeaders(req, env);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    let res;
    try {
      res = await route(req, env, new URL(req.url));
    } catch (err) {
      if (err instanceof HttpError) res = json({ error: err.message }, err.status);
      else if (err instanceof UserError) res = json({ error: err.message }, 400);
      else { console.error(err); res = json({ error: 'Something went wrong on the server.' }, 500); }
    }
    for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
    return res;
  },

  async scheduled(controller, env, ctx) {
    const now = controller.scheduledTime || Date.now();
    await sendDueReminders(env, now);
    if (new Date(now).getUTCMinutes() % 15 === 0) ctx.waitUntil(runPeriodic(env, now));
  },
};

// Exposed for tests.
export const _internal = { sendDueReminders, runPeriodic, clockChangeAlert, syncFeed, reminderPayload };
