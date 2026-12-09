// Subscribed calendars: any iCal (.ics) link — Google's "secret address in
// iCal format", Outlook's published calendar, iCloud public calendars.
import ICAL from 'ical.js';
import { TZ, isValidZone, formatLocal } from './schedule.js';

const MAX_BYTES = 3_000_000;
const MAX_ITERATIONS = 6000; // per recurring event, guards against runaway rules

export function normalizeFeedUrl(raw, { allowHttp = false } = {}) {
  let u = String(raw || '').trim();
  if (/^webcal:\/\//i.test(u)) u = 'https://' + u.slice(9);
  let url;
  try { url = new URL(u); } catch { throw new UserError('That doesn’t look like a link.'); }
  if (url.protocol !== 'https:' && !(allowHttp && url.hostname === 'localhost')) throw new UserError('Use the https:// (or webcal://) calendar link.');
  return url.toString();
}

export class UserError extends Error {}

export async function fetchFeed(url) {
  let res;
  try {
    res = await fetch(url, { headers: { Accept: 'text/calendar, text/plain;q=0.9, */*;q=0.1' }, redirect: 'follow' });
  } catch {
    throw new UserError('Couldn’t reach that calendar link.');
  }
  if (res.status === 404 || res.status === 403 || res.status === 401) {
    throw new UserError('The calendar link was refused — it may have been reset or made private.');
  }
  if (!res.ok) throw new UserError(`The calendar server answered ${res.status}.`);
  if (+res.headers.get('content-length') > MAX_BYTES) throw new UserError('That calendar is too large to sync.');
  const text = await res.text();
  if (text.length > MAX_BYTES) throw new UserError('That calendar is too large to sync.');
  if (!text.includes('BEGIN:VCALENDAR')) throw new UserError('That link isn’t an iCal (.ics) calendar.');
  return text;
}

// ICAL.Time → epoch ms, preferring the runtime's own IANA zone data.
function timeToMs(t) {
  if (t.zone === ICAL.Timezone.utcTimezone) return t.toJSDate().getTime();
  const tzid = t.zone && t.zone.tzid;
  const wall = { year: t.year, month: t.month, day: t.day, hour: t.hour, minute: t.minute };
  if (tzid && isValidZone(tzid)) return TZ.wallTimeToUtc(tzid, wall).getTime();
  if (t.zone && t.zone !== ICAL.Timezone.localTimezone && tzid && tzid !== 'floating') {
    return t.toUnixTime() * 1000; // a VTIMEZONE defined in the feed (e.g. Windows zone names)
  }
  return Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute); // floating → UTC
}

function zoneOf(t) {
  const tzid = t.zone && t.zone.tzid;
  return tzid && tzid !== 'UTC' && isValidZone(tzid) ? tzid : 'UTC';
}

const cancelled = (component) => String(component.getFirstPropertyValue('status') || '').toUpperCase() === 'CANCELLED';

function toOccurrence(event, startDate, endDate, startMs) {
  const tz = zoneOf(startDate);
  const wall = TZ.wallTimeInZone(tz, new Date(startMs));
  const endMs = endDate ? timeToMs(endDate) : startMs + 30 * 60000;
  return {
    uid: event.uid || '',
    title: (event.summary || '(No title)').slice(0, 200),
    start_ms: startMs,
    start_local: formatLocal(wall),
    tz,
    duration_min: Math.max(0, Math.min(24 * 60, Math.round((endMs - startMs) / 60000))),
  };
}

/** Timed (not all-day) occurrences starting in [fromMs, toMs), sorted. */
export function parseFeed(text, fromMs, toMs, max = 500) {
  const root = new ICAL.Component(ICAL.parse(text));
  for (const vtz of root.getAllSubcomponents('vtimezone')) {
    try { ICAL.TimezoneService.register(vtz); } catch { /* ignore broken zone blocks */ }
  }

  const masters = new Map();
  const orphans = [];
  const exceptions = [];
  for (const ve of root.getAllSubcomponents('vevent')) {
    const ev = new ICAL.Event(ve);
    if (ev.isRecurrenceException()) exceptions.push(ev);
    else if (ev.uid && !masters.has(ev.uid)) masters.set(ev.uid, ev);
    else orphans.push(ev);
  }
  for (const ex of exceptions) {
    const master = masters.get(ex.uid);
    if (master) master.relateException(ex);
    else orphans.push(ex); // a moved instance whose series isn't in the feed
  }

  const out = [];
  for (const ev of [...masters.values(), ...orphans]) {
    if (!ev.startDate || ev.startDate.isDate) continue; // all-day: no meeting time
    if (!ev.isRecurring() || ev.isRecurrenceException()) {
      if (cancelled(ev.component)) continue;
      const ms = timeToMs(ev.startDate);
      if (ms >= fromMs && ms < toMs) out.push(toOccurrence(ev, ev.startDate, ev.endDate, ms));
      continue;
    }
    const it = ev.iterator();
    for (let i = 0, next; i < MAX_ITERATIONS && (next = it.next()); i++) {
      const det = ev.getOccurrenceDetails(next);
      const ms = timeToMs(det.startDate);
      if (timeToMs(next) >= toMs && ms >= toMs) break;
      if (ms < fromMs || ms >= toMs || cancelled(det.item.component)) continue;
      out.push(toOccurrence(det.item, det.startDate, det.endDate, ms));
    }
  }
  out.sort((a, b) => a.start_ms - b.start_ms);
  return out.slice(0, max);
}
