/* Meeting fit: working hours, the 24-hour timeline, suggested times and
 * calendar links. Pure functions; the UI lives in components/convert. */
import { wallTimeInZone, wallTimeToUtc, formatTime, formatDate, calendarDayDiff, pad, type Day } from './tz';
import { city, abbr } from './zones';

export type Hours = { start: number; end: number };
export type HoursMap = Record<string, Hours>;

export const DEFAULT_HOURS: Hours = { start: 9 * 60, end: 17 * 60 };
const AWAKE = { start: 7 * 60, end: 22 * 60 }; // outside this counts as night
export const MEETING_MIN = 30; // meetings are checked as 30 minutes long
const STEP_MIN = 15;
export const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const RRULES: Record<string, string> = {
  daily: 'FREQ=DAILY',
  weekdays: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
  weekly: 'FREQ=WEEKLY',
};

export function hoursFor(map: HoursMap, tz: string): Hours {
  const h = map[tz];
  return h && Number.isFinite(h.start) && Number.isFinite(h.end) && h.start < h.end ? h : DEFAULT_HOURS;
}

export const toHM = (min: number) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
export function fromHM(hm: string) {
  const m = /^(\d{2}):(\d{2})$/.exec(hm || '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** 540 gives "9 AM", 570 gives "9:30 AM". */
export function fmtMin(min: number) {
  const h = Math.floor(min / 60) % 24, m = min % 60;
  return `${h % 12 || 12}${m ? `:${pad(m)}` : ''} ${h < 12 ? 'AM' : 'PM'}`;
}

/** Compact hour label for the timeline: "9a", "12p", "5:30p". */
export const shortHour = (h: number, m: number) => `${h % 12 || 12}${m ? `:${pad(m)}` : ''}${h < 12 ? 'a' : 'p'}`;

function dur(min: number) {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60), m = min % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

/* ---------- Fit of a moment in one zone ---------- */

function wallInfo(tz: string, at: Date) {
  const w = wallTimeInZone(tz, at);
  const dow = new Date(Date.UTC(w.year, w.month - 1, w.day)).getUTCDay();
  return { ...w, m: w.hour * 60 + w.minute, dow, weekend: dow === 0 || dow === 6 };
}

export type Status = 'work' | 'awake' | 'night';

export function status(map: HoursMap, tz: string, at: Date): Status {
  const w = wallInfo(tz, at), h = hoursFor(map, tz);
  if (!w.weekend && w.m >= h.start && w.m < h.end) return 'work';
  if (w.m >= AWAKE.start && w.m < AWAKE.end) return 'awake';
  return 'night';
}

export type Fit = ReturnType<typeof fit>;

/** How a meeting starting at `at` fits one zone's working day. */
export function fit(map: HoursMap, tz: string, at: Date) {
  const w = wallInfo(tz, at), h = hoursFor(map, tz);
  const early = Math.max(0, h.start - w.m);
  const late = Math.max(0, w.m + MEETING_MIN - h.end);
  const night = w.m < AWAKE.start || w.m >= AWAKE.end;
  return {
    tz, w, h, early, late, night, weekend: w.weekend,
    ok: !w.weekend && !early && !late,
    penalty: (w.weekend ? 1000 : 0) + (night ? 300 : 0) + early + late,
  };
}

function problem(f: Fit) {
  const c = city(f.tz), t = fmtMin(f.w.m);
  if (f.weekend) return `${c}: it’s ${DAYS_LONG[f.w.dow]}`;
  if (f.night) return `${c}: ${t}, the middle of the night`;
  if (f.early) return `${c}: ${t}, ${dur(f.early)} before work starts at ${fmtMin(f.h.start)}`;
  if (f.w.m >= f.h.end) return `${c}: ${t}, after work ends at ${fmtMin(f.h.end)}`;
  return `${c}: ${t}, a 30-min meeting runs ${dur(f.late)} past ${fmtMin(f.h.end)}`;
}

/** Short "who is stretched" label for a suggestion. */
function stretch(f: Fit) {
  const c = city(f.tz);
  if (f.weekend) return `${DAYS_LONG[f.w.dow]} in ${c}`;
  if (f.night) return `night in ${c}`;
  if (f.early) return `${dur(f.early)} early for ${c}`;
  return `${dur(f.late)} late for ${c}`;
}

export type Verdict = { tone: 'good' | 'meh' | 'bad'; title: string; lines: string[] };

export function verdict(map: HoursMap, from: string, to: string, at: Date): Verdict {
  const bad = [fit(map, from, at), fit(map, to, at)].filter((f) => !f.ok);
  if (!bad.length) {
    return { tone: 'good', title: 'Good time for both', lines: [`Inside working hours in ${city(from)} and ${city(to)}.`] };
  }
  const tone = bad.some((f) => f.night || f.weekend) ? 'bad' : 'meh';
  const who = bad.length === 2 ? 'either side' : city(bad[0].tz);
  return { tone, title: tone === 'bad' ? `Not ideal for ${who}` : `A stretch for ${who}`, lines: bad.map(problem) };
}

/* ---------- 24-hour timeline (columns are hours of the "from" day) ---------- */

export type TimelineCol = {
  hour: number; fromLabel: string; toLabel: string; fromStatus: Status; toStatus: Status;
  dayLabel: string; newDay: boolean; aria: string;
};

export function timeline(map: HoursMap, from: string, to: string, base: Day): TimelineCol[] {
  const cols: TimelineCol[] = [];
  let prevDay: string | null = null;
  for (let h = 0; h < 24; h++) {
    const at = wallTimeToUtc(from, { ...base, hour: h, minute: 0 });
    const wf = wallInfo(from, at);
    if (wf.hour !== h) continue; // the hour skipped by a spring-forward change
    const wt = wallInfo(to, at);
    const sf = status(map, from, at), st = status(map, to, at);
    const dayKey = `${wt.year}-${wt.month}-${wt.day}`;
    const dayLabel = dayKey !== prevDay ? DAYS[wt.dow] : '';
    prevDay = dayKey;
    const word = (s: Status) => (s === 'work' ? 'working' : s);
    cols.push({
      hour: h, fromLabel: shortHour(h, 0), toLabel: shortHour(wt.hour, wt.minute),
      fromStatus: sf, toStatus: st, dayLabel, newDay: !!dayLabel && h > 0,
      aria: `${fmtMin(h * 60)} in ${city(from)} (${word(sf)}) = ${fmtMin(wt.m)} ${DAYS[wt.dow]} in ${city(to)} (${word(st)})`,
    });
  }
  return cols;
}

/* ---------- Suggested times on a day ---------- */

export type Slot = { m: number; hour: number; minute: number; at: Date; a: Fit; b: Fit; penalty: number };
export type Suggestion = { slot: Slot; sub: string; from: string; to: string; dayShift: number };
export type Suggestions = { title: string; note: string; picks: Suggestion[] };

function slotsForDay(map: HoursMap, from: string, to: string, base: Day) {
  const slots: Slot[] = [];
  for (let m = 0; m < 24 * 60; m += STEP_MIN) {
    const hour = Math.floor(m / 60), minute = m % 60;
    const at = wallTimeToUtc(from, { ...base, hour, minute });
    const w = wallTimeInZone(from, at);
    if (w.hour !== hour || w.minute !== minute) continue; // skipped by a clock change
    const a = fit(map, from, at), b = fit(map, to, at);
    slots.push({ m, hour, minute, at, a, b, penalty: a.penalty + b.penalty });
  }
  return slots;
}

/** Consecutive start times grouped into windows. */
function groupRanges(good: Slot[]) {
  const ranges: Slot[][] = [];
  for (const x of good) {
    const last = ranges[ranges.length - 1];
    if (last && x.m === last[last.length - 1].m + STEP_MIN) last.push(x);
    else ranges.push([x]);
  }
  return ranges;
}

export function suggestions(map: HoursMap, from: string, to: string, base: Day): Suggestions {
  const noon = wallTimeToUtc(from, { ...base, hour: 12, minute: 0 });
  const title = `Best times · ${formatDate(from, noon)}`;
  const pick = (slot: Slot, sub: string): Suggestion => ({
    slot, sub, from: formatTime(from, slot.at), to: formatTime(to, slot.at), dayShift: calendarDayDiff(from, to, slot.at),
  });
  const slots = slotsForDay(map, from, to, base);
  const good = slots.filter((x) => x.penalty === 0);

  if (good.length) {
    const ranges = groupRanges(good);
    const fmtRange = (tz: string, r: Slot[]) => {
      const end = new Date(r[r.length - 1].at.getTime() + MEETING_MIN * 60000);
      return `${formatTime(tz, r[0].at)} – ${formatTime(tz, end)}`;
    };
    const note = `Both at work: ${ranges.map((r) =>
      `${fmtRange(from, r)} in ${city(from)} (${fmtRange(to, r)} in ${city(to)})`).join('; ')}`;
    const picks: Suggestion[] = [];
    for (const r of ranges) {
      for (let i = 0; i < r.length && picks.length < 3; i += 4) picks.push(pick(r[i], 'Working hours for both')); // hourly within a window
    }
    return { title, note, picks };
  }

  const best = slots.slice().sort((x, y) => x.penalty - y.penalty || x.m - y.m);
  if (!best.length || best[0].penalty >= 1000) {
    return { title, note: 'This date falls on a weekend for one side. Pick a weekday to see suggestions.', picks: [] };
  }
  return {
    title,
    note: 'Working hours don’t overlap on this day. Closest options for a 30-min meeting:',
    picks: best.slice(0, 3).sort((x, y) => x.m - y.m)
      .map((x) => pick(x, [x.a, x.b].filter((f) => !f.ok).map(stretch).join(' · '))),
  };
}

/* ---------- Text and links ---------- */

/** "9:00 AM MST in Provo (Tue, Dec 9) = 5:00 PM WAT in Lagos (Tue, Dec 9)" */
export function conversionLine(from: string, to: string, at: Date) {
  const side = (tz: string) => `${formatTime(tz, at)} ${abbr(tz, at)} in ${city(tz)} (${formatDate(tz, at)})`;
  return `${side(from)} = ${side(to)}`;
}

/** Google Calendar "new event" page, pre-filled. Wall time plus ctz keeps repeating events right across clock changes. */
export function gcalUrl({ title, start_local, tz, repeat = 'none', duration_min = 30, details = '' }: {
  title?: string; start_local: string; tz: string; repeat?: string; duration_min?: number; details?: string;
}) {
  const [d, t] = String(start_local).split('T');
  const [year, month, day] = d.split('-').map(Number);
  const [hour, minute] = t.split(':').map(Number);
  const start = wallTimeToUtc(tz, { year, month, day, hour, minute });
  const end = new Date(start.getTime() + (duration_min || 30) * 60000);
  const stamp = (w: Day & { hour: number; minute: number }) => `${w.year}${pad(w.month)}${pad(w.day)}T${pad(w.hour)}${pad(w.minute)}00`;
  const p = new URLSearchParams({
    action: 'TEMPLATE',
    text: title || 'Meeting',
    dates: `${stamp(wallTimeInZone(tz, start))}/${stamp(wallTimeInZone(tz, end))}`,
    ctz: tz,
  });
  if (details) p.set('details', details);
  if (RRULES[repeat]) p.set('recur', `RRULE:${RRULES[repeat]}`);
  return `https://calendar.google.com/calendar/render?${p}`;
}

/** Share link: ?from=…&to=…&at=YYYY-MM-DDTHH:MM, wall time in "from". */
export function shareUrl(from: string, to: string, date: string, time: string) {
  const url = new URL('/', location.origin);
  url.search = new URLSearchParams({ from, to, at: `${date}T${time}` }).toString();
  return url.toString();
}

/* ---------- Workday at a glance ---------- */

/** "morning", "afternoon", "evening" or "night" for an hour of the day. */
function partOfDay(hour: number) {
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 21) return 'evening';
  return 'night';
}

export type GlanceSide = {
  tz: string;
  other: string;
  /** Day name when this side is off on that date (weekend), else null. */
  dayOff: string | null;
  hours: string;           // "9:00 AM – 5:00 PM"
  abbr: string;            // "MST"
  otherStart: string;      // "5:00 PM"
  otherEnd: string;        // "1:00 AM"
  endShift: number;        // the end falls on the next (+1) or previous (-1) day in the other zone
  startShift: number;
  partOfDay: string;       // the other side's part of day: "evening into night"
};

export type GlanceWindow = { hour: number; minute: number; from: string; to: string; toShift: number };

export type Glance = {
  date: string;
  sides: [GlanceSide, GlanceSide];
  overlap: (GlanceWindow & { fromEnd: string; toEnd: string })[];
  closest: (GlanceWindow & { sub: string }) | null;
};

/** Each side's working hours on a date, in the other side's time, and whether they overlap. */
export function glance(map: HoursMap, from: string, to: string, base: Day): Glance {
  const noon = wallTimeToUtc(from, { ...base, hour: 12, minute: 0 });
  const side = (tz: string, other: string): GlanceSide => {
    const h = hoursFor(map, tz);
    const start = wallTimeToUtc(tz, { ...base, hour: Math.floor(h.start / 60), minute: h.start % 60 });
    const end = wallTimeToUtc(tz, { ...base, hour: Math.floor(h.end / 60), minute: h.end % 60 });
    const dow = new Date(Date.UTC(base.year, base.month - 1, base.day)).getUTCDay();
    const lastMinute = new Date(end.getTime() - 60000);
    const p1 = partOfDay(wallTimeInZone(other, start).hour), p2 = partOfDay(wallTimeInZone(other, lastMinute).hour);
    return {
      tz, other,
      dayOff: dow === 0 || dow === 6 ? DAYS_LONG[dow] : null,
      hours: `${formatTime(tz, start)} – ${formatTime(tz, end)}`,
      abbr: abbr(tz, start),
      otherStart: formatTime(other, start),
      otherEnd: formatTime(other, end),
      startShift: calendarDayDiff(tz, other, start),
      endShift: calendarDayDiff(tz, other, end),
      partOfDay: p1 === p2 ? p1 : `${p1} into ${p2}`,
    };
  };

  const slots = slotsForDay(map, from, to, base);
  const win = (x: Slot): GlanceWindow => ({
    hour: x.hour, minute: x.minute, from: formatTime(from, x.at), to: formatTime(to, x.at), toShift: calendarDayDiff(from, to, x.at),
  });
  const overlap = groupRanges(slots.filter((x) => x.penalty === 0)).map((r) => {
    const end = new Date(r[r.length - 1].at.getTime() + MEETING_MIN * 60000);
    return { ...win(r[0]), fromEnd: formatTime(from, end), toEnd: formatTime(to, end) };
  });
  const best = overlap.length ? null : slots.slice().sort((x, y) => x.penalty - y.penalty || x.m - y.m)[0];
  const closest = best && best.penalty < 1000
    ? { ...win(best), sub: [best.a, best.b].filter((f) => !f.ok).map(stretch).join(' · ') }
    : null;

  return { date: formatDate(from, noon), sides: [side(from, to), side(to, from)], overlap, closest };
}
