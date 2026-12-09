'use client';
/* App-wide state: the two zones, the converter's time, working hours,
 * theme and a clock that ticks on each minute. It lives in the root
 * layout, so it survives moving between pages. */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { wallTimeInZone, wallTimeToUtc, formatTime, formatDate, dateKey, hmKey, parseWall, type Wall } from '@/lib/tz';
import { isValidZone, deviceZone, city, abbr, primeNames } from '@/lib/zones';
import { DEFAULT_HOURS, type HoursMap } from '@/lib/planner';
import { KEYS, store, track } from '@/lib/storage';

export type Zones = { from: string; to: string };
export type Theme = 'dark' | 'light';

const DEFAULT_ZONES: Zones = { from: 'America/Denver', to: 'Africa/Lagos' };
const THEME_COLORS: Record<Theme, string> = { dark: '#171412', light: '#FFFFFF' };

type AppState = {
  ready: boolean;
  now: Date;
  zones: Zones;
  /** The converter's date and time in the "from" zone: the single source of truth. */
  date: string;
  time: string;
  wall: Wall | null;
  instant: Date;
  /** The "to" side, derived. */
  toTime: string;
  sharedNote: string | null;
  hours: HoursMap;
  theme: Theme;
  setZone(slot: keyof Zones, id: string): void;
  swap(): void;
  setDate(v: string): void;
  setTime(v: string): void;
  setToTime(v: string): void;
  pickTime(hour: number, minute: number): void;
  saveHours(map: HoursMap): void;
  setTheme(t: Theme): void;
};

const Ctx = createContext<AppState | null>(null);

export function useApp() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp outside AppProvider');
  return v;
}

function loadZones(): Zones {
  const s = store.json<Zones>(KEYS.zones);
  if (s && isValidZone(s.from) && isValidZone(s.to)) return { from: s.from, to: s.to };
  // First visit: convert into the visitor's own zone when we can detect it.
  const dz = deviceZone();
  return dz && dz !== DEFAULT_ZONES.from ? { from: DEFAULT_ZONES.from, to: dz } : { ...DEFAULT_ZONES };
}

/** Today's date in the zone, with the time rounded up to the next half hour. */
function defaultInputs(tz: string) {
  const w = wallTimeInZone(tz, new Date());
  const mins = Math.min(Math.ceil((w.hour * 60 + w.minute) / 30) * 30, 23 * 60 + 30);
  return { date: dateKey(w), time: hmKey({ hour: Math.floor(mins / 60), minute: mins % 60 }) };
}

/** ?from=…&to=…&at=YYYY-MM-DDTHH:MM (wall time in "from"). */
function readSharedLink() {
  const q = new URLSearchParams(location.search);
  const from = q.get('from'), to = q.get('to');
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/.exec(q.get('at') || '');
  if (!m || !from || !to || from === to || !isValidZone(from) || !isValidZone(to)) return null;
  return { zones: { from, to }, date: m[1], time: m[2] };
}

function useMinuteClock() {
  const [now, setNow] = useState(() => new Date(0));
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      setNow(new Date());
      timer = setTimeout(tick, 60000 - (Date.now() % 60000) + 20);
    };
    tick();
    const onVisible = () => { if (!document.hidden) setNow(new Date()); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, []);
  return now;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const now = useMinuteClock();
  const [ready, setReady] = useState(false);
  const [zones, setZones] = useState<Zones>(DEFAULT_ZONES);
  const [date, setDateRaw] = useState('');
  const [time, setTimeRaw] = useState('');
  const [sharedNote, setSharedNote] = useState<string | null>(null);
  const [hours, setHours] = useState<HoursMap>({});
  const [theme, setThemeRaw] = useState<Theme>('dark');

  // Everything that depends on the device (storage, clock, URL) loads after the first paint.
  useEffect(() => {
    const shared = readSharedLink();
    const z = shared ? shared.zones : loadZones();
    setZones(z);
    if (shared) {
      setDateRaw(shared.date);
      setTimeRaw(shared.time);
      history.replaceState(null, '', location.pathname);
      const at = wallTimeToUtc(z.from, parseWall(shared.date, shared.time)!);
      const dz = deviceZone();
      let text = 'Shared meeting time';
      if (dz && dz !== z.from && dz !== z.to) {
        text += ` · for you in ${city(dz)}: ${formatTime(dz, at)} ${abbr(dz, at)}, ${formatDate(dz, at)}`;
      }
      setSharedNote(text);
      track('shared-link-opened');
    } else {
      const d = defaultInputs(z.from);
      setDateRaw(d.date);
      setTimeRaw(d.time);
    }
    const h = store.json<HoursMap>(KEYS.hours);
    if (h && typeof h === 'object') setHours(h);
    setThemeRaw(document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
    setReady(true);
    primeNames(); // background: index MST/MDT-style names for search
  }, []);

  const wall = useMemo(() => parseWall(date, time), [date, time]);
  const instant = useMemo(
    () => (wall ? wallTimeToUtc(zones.from, wall) : now),
    [wall, zones.from, now],
  );
  const toTime = useMemo(() => (wall ? hmKey(wallTimeInZone(zones.to, instant)) : ''), [wall, zones.to, instant]);

  const persistZones = useCallback((z: Zones) => {
    setZones(z);
    store.set(KEYS.zones, JSON.stringify(z));
  }, []);

  const setZone = useCallback((slot: keyof Zones, id: string) => {
    if (!isValidZone(id)) return;
    setSharedNote(null);
    persistZones({ ...zones, [slot]: id });
  }, [zones, persistZones]);

  const swap = useCallback(() => {
    setSharedNote(null);
    const next = { from: zones.to, to: zones.from };
    persistZones(next);
    if (wall) { // keep the same moment across the swap
      const w = wallTimeInZone(next.from, instant);
      setDateRaw(dateKey(w));
      setTimeRaw(hmKey(w));
    }
  }, [zones, wall, instant, persistZones]);

  const setDate = useCallback((v: string) => { setSharedNote(null); setDateRaw(v); }, []);
  const setTime = useCallback((v: string) => { setSharedNote(null); setTimeRaw(v); }, []);

  // The "to" time is read on the to-zone date currently shown.
  const setToTime = useCallback((v: string) => {
    const t = /^(\d{2}):(\d{2})/.exec(v);
    if (!t) return;
    setSharedNote(null);
    const shown = wallTimeInZone(zones.to, instant);
    const at = wallTimeToUtc(zones.to, { ...shown, hour: +t[1], minute: +t[2] });
    const w = wallTimeInZone(zones.from, at);
    setDateRaw(dateKey(w));
    setTimeRaw(hmKey(w));
  }, [zones, instant]);

  const pickTime = useCallback((hour: number, minute: number) => {
    setSharedNote(null);
    setTimeRaw(hmKey({ hour, minute }));
  }, []);

  const saveHours = useCallback((map: HoursMap) => {
    const clean: HoursMap = {};
    for (const [tz, h] of Object.entries(map)) {
      if (h.start !== DEFAULT_HOURS.start || h.end !== DEFAULT_HOURS.end) clean[tz] = h;
    }
    setHours(clean);
    store.set(KEYS.hours, JSON.stringify(clean));
    track('working-hours-saved');
  }, []);

  const setTheme = useCallback((t: Theme) => {
    setThemeRaw(t);
    document.documentElement.dataset.theme = t;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLORS[t]);
    store.set(KEYS.theme, t);
  }, []);

  const value = useMemo<AppState>(() => ({
    ready, now, zones, date, time, wall, instant, toTime, sharedNote, hours, theme,
    setZone, swap, setDate, setTime, setToTime, pickTime, saveHours, setTheme,
  }), [ready, now, zones, date, time, wall, instant, toTime, sharedNote, hours, theme,
    setZone, swap, setDate, setTime, setToTime, pickTime, saveHours, setTheme]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
