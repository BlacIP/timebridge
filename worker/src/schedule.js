// Recurrence, reminder timing and clock-change detection. All zone math
// uses src/tz.js, the same Intl-based helpers as the app, so server and app always agree.
import TZ from './tz.js';

export { TZ };

export const REPEATS = ['none', 'daily', 'weekdays', 'weekly'];
const MIN = 60000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

// Intl gives "GMT+1" for some zones; these have well-known letter names.
const ABBR_OVERRIDES = { 'Africa/Lagos': 'WAT', 'Africa/Kinshasa': 'WAT' };
export const abbr = (tz, date) => TZ.zoneAbbr(tz, date, ABBR_OVERRIDES[tz]);

export function isValidZone(tz) {
  if (typeof tz !== 'string' || !tz) return false;
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
}

export function parseLocal(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(s || '');
  if (!m) return null;
  const [year, month, day, hour, minute] = m.slice(1).map(Number);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return null;
  return { year, month, day, hour, minute };
}

const pad = (n) => String(n).padStart(2, '0');
export const formatLocal = (w) => `${w.year}-${pad(w.month)}-${pad(w.day)}T${pad(w.hour)}:${pad(w.minute)}`;

const weekday = (d) => new Date(Date.UTC(d.year, d.month - 1, d.day)).getUTCDay();
const dayNum = (d) => Date.UTC(d.year, d.month - 1, d.day) / DAY;
function addDays(d, n) {
  const x = new Date(Date.UTC(d.year, d.month - 1, d.day + n));
  return { year: x.getUTCFullYear(), month: x.getUTCMonth() + 1, day: x.getUTCDate() };
}

/** Start instants (ms) of an event's occurrences in [fromMs, toMs). */
export function occurrences(ev, fromMs, toMs, limit = 1000) {
  const start = parseLocal(ev.start_local);
  if (!start) return [];
  if (!ev.repeat || ev.repeat === 'none') {
    const ms = TZ.wallTimeToUtc(ev.tz, start).getTime();
    return ms >= fromMs && ms < toMs ? [ms] : [];
  }
  const startDow = weekday(start);
  // Walk calendar days in the event's own zone (±1 day of slack at the edges).
  let d = addDays(TZ.wallTimeInZone(ev.tz, new Date(fromMs)), -1);
  if (dayNum(d) < dayNum(start)) d = { year: start.year, month: start.month, day: start.day };
  const last = dayNum(addDays(TZ.wallTimeInZone(ev.tz, new Date(toMs)), 1));
  const out = [];
  for (; dayNum(d) <= last && out.length < limit; d = addDays(d, 1)) {
    const dow = weekday(d);
    if (ev.repeat === 'weekdays' && (dow === 0 || dow === 6)) continue;
    if (ev.repeat === 'weekly' && dow !== startDow) continue;
    const ms = TZ.wallTimeToUtc(ev.tz, { ...d, hour: start.hour, minute: start.minute }).getTime();
    if (ms >= fromMs && ms < toMs) out.push(ms);
  }
  return out;
}

/** The next reminder strictly after `afterMs`, or nulls if none is due. */
export function nextReminder(ev, afterMs) {
  if (ev.remind_min == null || ev.remind_min < 0) return { fireAt: null, startAt: null };
  const lead = ev.remind_min * MIN;
  const horizon = ev.repeat && ev.repeat !== 'none' ? 400 * DAY : 3650 * DAY;
  const [startAt] = occurrences(ev, afterMs + lead + 1, afterMs + lead + horizon, 1);
  return startAt == null ? { fireAt: null, startAt: null } : { fireAt: startAt - lead, startAt };
}

const gap = (fromTz, toTz, ms) => TZ.zoneOffsetMs(toTz, new Date(ms)) - TZ.zoneOffsetMs(fromTz, new Date(ms));

/**
 * The next moment the gap between two zones changes (a DST switch in either),
 * within `horizonMs`. Returns { at, beforeMin, afterMin, zone } or null.
 */
export function nextGapChange(fromTz, toTz, nowMs, horizonMs = 8 * DAY) {
  const base = gap(fromTz, toTz, nowMs);
  for (let t = nowMs + HOUR; t <= nowMs + horizonMs; t += HOUR) {
    const g = gap(fromTz, toTz, t);
    if (g === base) continue;
    let lo = t - HOUR, hi = t; // binary-search the switch to the minute
    while (hi - lo > MIN) {
      const mid = lo + Math.max(MIN, Math.floor((hi - lo) / 2 / MIN) * MIN);
      if (gap(fromTz, toTz, mid) === base) lo = mid; else hi = mid;
    }
    const fromChanged = TZ.zoneOffsetMs(fromTz, new Date(lo)) !== TZ.zoneOffsetMs(fromTz, new Date(hi));
    return { at: hi, beforeMin: base / MIN, afterMin: g / MIN, zone: fromChanged ? fromTz : toTz };
  }
  return null;
}

export function gapSpan(min) {
  const a = Math.abs(min);
  const h = Math.floor(a / 60), m = a % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

export function gapPhrase(min) {
  return min === 0 ? 'on the same time as' : `${gapSpan(min)} ${min > 0 ? 'ahead of' : 'behind'}`;
}
