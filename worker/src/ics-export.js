// Calendar files (iCalendar, RFC 5545) for Apple Calendar, Outlook and others.
//  - icsResponse: one event from query parameters ("Add to Apple Calendar").
//    Served from the API (not a blob in the page) because iPhone home-screen
//    apps can't download files, but they do open text/calendar links.
//  - calendarFeed: every TimeBridge event of one person, as a subscribable
//    calendar that Apple Calendar re-reads on its own (webcal://).
import { TZ, REPEATS, isValidZone, parseLocal, occurrences, abbr } from './schedule.js';

const MIN = 60000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

const RRULES = {
  daily: 'FREQ=DAILY',
  weekdays: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
  weekly: 'FREQ=WEEKLY',
};
const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

const pad = (n) => String(n).padStart(2, '0');
const escapeText = (s) => s.replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

// RFC 5545 line folding: max 75 octets, continuation lines start with a space.
function fold(line) {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out = [];
  let cur = '', len = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (len + n > (out.length ? 74 : 75)) { out.push(cur); cur = ''; len = 0; }
    cur += ch; len += n;
  }
  out.push(cur);
  return out.join('\r\n ');
}

const utcStamp = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const localStamp = (w) => `${w.year}${pad(w.month)}${pad(w.day)}T${pad(w.hour)}${pad(w.minute)}00`;
const fileBody = (lines) => lines.map(fold).join('\r\n') + '\r\n';

/* ---------- VTIMEZONE: the zone's daylight-saving rules, from Intl ---------- */

// Offset changes within one year: [{ at, from, to }] (offsets in ms).
function transitions(tz, year) {
  const out = [];
  const end = Date.UTC(year + 1, 0, 1);
  const t = Date.UTC(year, 0, 1);
  let off = TZ.zoneOffsetMs(tz, new Date(t));
  for (let x = t + 6 * HOUR; x <= end; x += 6 * HOUR) {
    const o = TZ.zoneOffsetMs(tz, new Date(x));
    if (o === off) continue;
    let lo = (x - 6 * HOUR) / MIN, hi = x / MIN; // minutes; offset(lo) = off, offset(hi) = o
    while (hi - lo > 1) {
      const mid = Math.floor((lo + hi) / 2);
      if (TZ.zoneOffsetMs(tz, new Date(mid * MIN)) === off) lo = mid; else hi = mid;
    }
    out.push({ at: hi * MIN, from: off, to: o });
    off = o;
  }
  return out;
}

// A transition as a yearly rule: month, weekday, which one (1-4, or "last"), local time.
function ruleOf(tr) {
  const d = new Date(tr.at + tr.from); // wall clock just before the change
  const month = d.getUTCMonth() + 1, day = d.getUTCDate(), wd = d.getUTCDay();
  const dim = new Date(Date.UTC(d.getUTCFullYear(), month, 0)).getUTCDate();
  return { month, wd, nth: Math.ceil(day / 7), last: day + 7 > dim, hour: d.getUTCHours(), minute: d.getUTCMinutes() };
}

function nthWeekday(year, month, wd, nth) {
  if (nth > 0) {
    const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
    return 1 + ((wd - first + 7) % 7) + (nth - 1) * 7;
  }
  const dim = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const lastWd = new Date(Date.UTC(year, month - 1, dim)).getUTCDay();
  return dim - ((lastWd - wd + 7) % 7);
}

function utcOffset(ms) {
  const m = Math.round(ms / MIN), a = Math.abs(m);
  return `${m < 0 ? '-' : '+'}${pad(Math.floor(a / 60))}${pad(a % 60)}`;
}

// VTIMEZONE lines, or null when the zone's rules don't fit a simple yearly
// pattern (clients then fall back to the IANA name in TZID).
export function vtimezone(tz, now = Date.now()) {
  const year = new Date(now).getUTCFullYear();
  const a = transitions(tz, year), b = transitions(tz, year + 1);
  const head = ['BEGIN:VTIMEZONE', `TZID:${tz}`];
  if (!a.length && !b.length) {
    const off = utcOffset(TZ.zoneOffsetMs(tz, new Date(now)));
    return [...head, 'BEGIN:STANDARD', 'DTSTART:19700101T000000', `TZOFFSETFROM:${off}`, `TZOFFSETTO:${off}`,
      `TZNAME:${abbr(tz, new Date(now))}`, 'END:STANDARD', 'END:VTIMEZONE'];
  }
  if (a.length !== 2 || b.length !== 2) return null;
  const lines = [...head];
  for (let i = 0; i < 2; i++) {
    const r1 = ruleOf(a[i]), r2 = ruleOf(b[i]);
    if (r1.month !== r2.month || r1.wd !== r2.wd || r1.hour !== r2.hour || r1.minute !== r2.minute) return null;
    let nth;
    if (r1.last && r2.last) nth = -1; // "last Sunday" is the common rule (EU, Chatham)
    else if (r1.nth === r2.nth && r1.nth < 5) nth = r1.nth;
    else return null;
    const kind = a[i].to > a[i].from ? 'DAYLIGHT' : 'STANDARD';
    const day = nthWeekday(1970, r1.month, r1.wd, nth);
    lines.push(
      `BEGIN:${kind}`,
      `DTSTART:1970${pad(r1.month)}${pad(day)}T${pad(r1.hour)}${pad(r1.minute)}00`,
      `RRULE:FREQ=YEARLY;BYMONTH=${r1.month};BYDAY=${nth}${WEEKDAYS[r1.wd]}`,
      `TZOFFSETFROM:${utcOffset(a[i].from)}`,
      `TZOFFSETTO:${utcOffset(a[i].to)}`,
      `TZNAME:${abbr(tz, new Date(a[i].at + HOUR))}`,
      `END:${kind}`,
    );
  }
  lines.push('END:VTIMEZONE');
  return lines;
}

/* ---------- Events ---------- */

// ev: { title, start_local, tz, repeat, remind_min, duration_min }
function eventLines(ev, { uid, description, now }) {
  const start = parseLocal(ev.start_local);
  const startMs = TZ.wallTimeToUtc(ev.tz, start).getTime();
  const endMs = startMs + (ev.duration_min || 30) * MIN;
  const lines = ['BEGIN:VEVENT', `UID:${uid}`, `DTSTAMP:${utcStamp(now)}`];
  if (ev.repeat === 'none' || ev.tz === 'UTC') {
    lines.push(`DTSTART:${utcStamp(startMs)}`, `DTEND:${utcStamp(endMs)}`);
  } else {
    // Repeating: anchor to the meeting's own zone so it follows its clock changes.
    const end = TZ.wallTimeInZone(ev.tz, new Date(endMs));
    lines.push(`DTSTART;TZID=${ev.tz}:${localStamp(start)}`, `DTEND;TZID=${ev.tz}:${localStamp(end)}`);
  }
  if (RRULES[ev.repeat]) lines.push(`RRULE:${RRULES[ev.repeat]}`);
  lines.push(`SUMMARY:${escapeText(ev.title)}`, `DESCRIPTION:${escapeText(description)}`);
  if (ev.remind_min != null) {
    lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escapeText(ev.title)}`, `TRIGGER:-PT${ev.remind_min}M`, 'END:VALARM');
  }
  lines.push('END:VEVENT');
  return lines;
}

// VTIMEZONE blocks for the zones repeating events are anchored to.
function zoneBlocks(events, now) {
  const zones = [...new Set(events.filter((e) => e.repeat !== 'none' && e.tz !== 'UTC').map((e) => e.tz))];
  return zones.flatMap((tz) => vtimezone(tz, now) || []);
}

export function icsResponse(url) {
  const q = url.searchParams;
  const title = (q.get('title') || 'Meeting').slice(0, 120);
  const tz = q.get('tz');
  const start = parseLocal(q.get('start'));
  const repeat = q.get('repeat') || 'none';
  const remind = q.get('remind') === '' || q.get('remind') == null ? null : Number(q.get('remind'));
  // Optional notes, e.g. the meeting time in the other zone.
  const details = (q.get('details') || '').slice(0, 500).trim();
  const duration = Math.min(Math.max(Number(q.get('dur')) || 30, 0), 1440);
  if (!start || !isValidZone(tz) || !REPEATS.includes(repeat) || (remind !== null && !(remind >= 0 && remind <= 1440))) {
    return new Response('Bad event parameters', { status: 400 });
  }

  const now = Date.now();
  const ev = { title, start_local: q.get('start'), tz, repeat, remind_min: remind, duration_min: duration };
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//TimeBridge//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    ...zoneBlocks([ev], now),
    ...eventLines(ev, {
      uid: `${crypto.randomUUID()}@timebridge`,
      description: details ? `${details}\n\nAdded from TimeBridge` : 'Added from TimeBridge',
      now,
    }),
    'END:VCALENDAR',
  ];

  const filename = title.replace(/[^\w -]+/g, '').trim().slice(0, 40) || 'event';
  return new Response(fileBody(lines), {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `inline; filename="${filename}.ics"`,
      'Cache-Control': 'no-store',
    },
  });
}

/* ---------- Subscription feed ---------- */

// describe(ms) → "9:00 AM MST Provo = 5:00 PM WAT Lagos" in the person's two zones.
export function calendarFeed(events, describe, now = Date.now()) {
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//TimeBridge//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'X-WR-CALNAME:TimeBridge',
    'X-WR-CALDESC:Meetings from TimeBridge. Edit them in the app and this calendar follows.',
    'X-APPLE-CALENDAR-COLOR:#F97316',
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
    ...zoneBlocks(events, now),
  ];
  for (const ev of events) {
    const first = TZ.wallTimeToUtc(ev.tz, parseLocal(ev.start_local)).getTime();
    let when = describe(first);
    if (ev.repeat !== 'none') {
      // The other zone's time shifts when clocks change, so show the next one.
      const [next] = occurrences(ev, now - HOUR, now + 400 * DAY, 1);
      when = `${next ? 'Next: ' + describe(next) : when}\nSet in ${ev.tz} time.`;
    }
    lines.push(...eventLines(ev, { uid: `${ev.id}@timebridge`, description: `${when}\n\nFrom TimeBridge`, now }));
  }
  lines.push('END:VCALENDAR');
  return new Response(fileBody(lines), {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="timebridge.ics"',
      'Cache-Control': 'no-cache, max-age=0',
    },
  });
}
