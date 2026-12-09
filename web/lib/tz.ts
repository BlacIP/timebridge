/* Pure time zone helpers built on the Intl API: no libraries, DST-safe. */

export type Wall = { year: number; month: number; day: number; hour: number; minute: number };
export type Day = { year: number; month: number; day: number };

// Intl.DateTimeFormat construction is expensive; cache formatters per zone and style.
const fmtCache = new Map<string, Intl.DateTimeFormat>();
function formatter(key: string, options: Intl.DateTimeFormatOptions) {
  let f = fmtCache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', options);
    fmtCache.set(key, f);
  }
  return f;
}

function partsIn(timeZone: string, date: Date, withSeconds: boolean) {
  const dtf = formatter((withSeconds ? 'ps:' : 'p:') + timeZone, {
    timeZone, hour12: false,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit',
    ...(withSeconds ? { second: '2-digit' } : {}),
  });
  const p: Record<string, string> = {};
  for (const part of dtf.formatToParts(date)) p[part.type] = part.value;
  return p;
}

/** Milliseconds the zone is ahead of UTC at the given instant. */
export function zoneOffsetMs(timeZone: string, date: Date) {
  const p = partsIn(timeZone, date, true);
  const asUTC = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
  return asUTC - Math.floor(date.getTime() / 1000) * 1000;
}

/** The UTC instant of a wall-clock time in a zone. Iterates twice so times near a DST switch resolve correctly. */
export function wallTimeToUtc(timeZone: string, { year, month, day, hour, minute }: Wall) {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  let offset = zoneOffsetMs(timeZone, new Date(guess));
  offset = zoneOffsetMs(timeZone, new Date(guess - offset));
  return new Date(guess - offset);
}

/** Calendar fields of an instant as seen in a zone. */
export function wallTimeInZone(timeZone: string, date: Date): Wall {
  const p = partsIn(timeZone, date, false);
  return { year: +p.year, month: +p.month, day: +p.day, hour: +p.hour % 24, minute: +p.minute };
}

/** Zone name: 'short' gives "MDT", 'long' gives "Mountain Daylight Time", 'longGeneric' gives "Mountain Time". */
export function zoneName(timeZone: string, date: Date, style: Intl.DateTimeFormatOptions['timeZoneName'] = 'short') {
  let dtf: Intl.DateTimeFormat;
  try {
    dtf = formatter(`n:${style}:${timeZone}`, { timeZone, timeZoneName: style });
  } catch {
    dtf = formatter(`n:long:${timeZone}`, { timeZone, timeZoneName: 'long' });
  }
  return dtf.formatToParts(date).find((x) => x.type === 'timeZoneName')?.value || '';
}

/** Short zone name ("MDT"), or the fallback when Intl only offers "GMT+1". */
export function zoneAbbr(timeZone: string, date: Date, fallback?: string) {
  const abbr = zoneName(timeZone, date, 'short');
  return /^GMT/i.test(abbr) && fallback ? fallback : abbr || fallback || '';
}

export function formatTime(timeZone: string, date: Date) {
  return formatter(`t:${timeZone}`, { timeZone, hour: 'numeric', minute: '2-digit', hour12: true }).format(date);
}

export function formatDate(timeZone: string, date: Date) {
  return formatter(`d:${timeZone}`, { timeZone, weekday: 'short', month: 'short', day: 'numeric' }).format(date);
}

/** Whole days the wall-clock date in zoneB is ahead of zoneA (-1, 0 or +1). */
export function calendarDayDiff(zoneA: string, zoneB: string, date: Date) {
  const a = wallTimeInZone(zoneA, date);
  const b = wallTimeInZone(zoneB, date);
  return Math.round((Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)) / 86400000);
}

export const pad = (n: number) => String(n).padStart(2, '0');
export const dateKey = (d: Day) => `${d.year}-${pad(d.month)}-${pad(d.day)}`;
export const hmKey = (w: { hour: number; minute: number }) => `${pad(w.hour)}:${pad(w.minute)}`;

export function addDays(d: Day, n: number): Day {
  const x = new Date(Date.UTC(d.year, d.month - 1, d.day + n));
  return { year: x.getUTCFullYear(), month: x.getUTCMonth() + 1, day: x.getUTCDate() };
}

/** "2026-12-09" + "09:30" into wall fields, or null when either is empty. */
export function parseWall(date: string, time: string): Wall | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date || '');
  const t = /^(\d{2}):(\d{2})/.exec(time || '');
  if (!d || !t) return null;
  return { year: +d[1], month: +d[2], day: +d[3], hour: +t[1], minute: +t[2] };
}
