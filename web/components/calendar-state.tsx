'use client';
/* Calendar data: the month on screen, the selected day, events in the
 * visible six weeks (with an offline copy), and the server-side settings
 * (zones and clock-change alerts) that the reminders depend on. */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { addDays, dateKey, wallTimeInZone, wallTimeToUtc, type Day } from '@/lib/tz';
import { city } from '@/lib/zones';
import * as Api from '@/lib/api';
import { KEYS, store } from '@/lib/storage';
import { useApp } from './app-state';

export type CalItem = {
  id: string;
  title: string;
  at: number;
  duration_min?: number;
  source?: 'manual' | 'feed';
  feed_name?: string;
  repeat: string;
  remind_min: number | null;
  tz: string;
  start_local: string;
};

type Slot = 'from' | 'to';
type CacheEntry = { list: CalItem[]; at: number };

type CalendarState = {
  started: boolean;
  start(): void;
  items: CalItem[];
  loadError: string | null;
  shown: { year: number; month: number };
  selected: Day;
  calZone: string;
  otherZone: string;
  gridStart: Day;
  load(): Promise<void>;
  goTo(d: Day): void;
  focusInstant(ms: number): void;
  shiftMonth(n: number): void;
  toggleZone(): void;
  dstAlerts: boolean;
  setDstAlerts(on: boolean): void;
  markUsed(): void;
  syncSettings(): void;
};

const Ctx = createContext<CalendarState | null>(null);

export function useCalendar() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useCalendar outside CalendarProvider');
  return v;
}

export const REMIND_OPTIONS: [number | null, string][] = [
  [null, 'No reminder'], [0, 'At start time'], [5, '5 min before'], [10, '10 min before'],
  [15, '15 min before'], [30, '30 min before'], [60, '1 hour before'], [120, '2 hours before'], [1440, '1 day before'],
];
export const REPEAT_LABELS: Record<string, string> = { daily: 'Every day', weekdays: 'Weekdays', weekly: 'Weekly' };

export function remindText(min: number | null | undefined) {
  if (min == null) return 'No reminder';
  if (min === 0) return 'Reminder at start';
  if (min === 60) return 'Reminder 1 h before';
  if (min === 120) return 'Reminder 2 h before';
  if (min === 1440) return 'Reminder 1 day before';
  return `Reminder ${min} min before`;
}

const todayIn = (tz: string): Day => {
  const w = wallTimeInZone(tz, new Date());
  return { year: w.year, month: w.month, day: w.day };
};

function readCache(): Record<string, CacheEntry> {
  return store.json<Record<string, CacheEntry>>(KEYS.calCache) || {};
}
function writeCache(key: string, list: CalItem[]) {
  const cache = readCache();
  cache[key] = { list, at: Date.now() };
  const keys = Object.keys(cache).sort((a, b) => cache[b].at - cache[a].at).slice(0, 4);
  store.set(KEYS.calCache, JSON.stringify(Object.fromEntries(keys.map((k) => [k, cache[k]]))));
}

export function CalendarProvider({ children }: { children: ReactNode }) {
  const app = useApp();
  const [started, setStarted] = useState(false);
  const [slot, setSlot] = useState<Slot>('to');
  const [shown, setShown] = useState({ year: 2000, month: 1 });
  const [selected, setSelected] = useState<Day>({ year: 2000, month: 1, day: 1 });
  const [items, setItems] = useState<CalItem[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [dstAlerts, setDstAlertsRaw] = useState(true);
  const loadSeq = useRef(0);
  const dstRef = useRef(true);

  const calZone = app.zones[slot];
  const otherZone = app.zones[slot === 'to' ? 'from' : 'to'];

  const gridStart = useMemo(() => {
    const dow = (new Date(Date.UTC(shown.year, shown.month - 1, 1)).getUTCDay() + 6) % 7; // Monday first
    return addDays({ year: shown.year, month: shown.month, day: 1 }, -dow);
  }, [shown]);

  const used = () => store.get(KEYS.used) === '1';
  const markUsed = useCallback(() => store.set(KEYS.used, '1'), []);

  const settingsTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const zonesRef = useRef(app.zones);
  zonesRef.current = app.zones;
  // The server's copy of the alerts setting is read before anything is written
  // back, so a launch never switches alerts on that the user turned off.
  const settingsLoaded = useRef(false);
  const loadSettings = useCallback(async () => {
    try {
      const { settings } = await Api.request<{ settings: { dst_alerts?: boolean } }>('/api/me');
      dstRef.current = !!settings.dst_alerts;
      setDstAlertsRaw(!!settings.dst_alerts);
      settingsLoaded.current = true;
    } catch { /* offline: keep what we have */ }
  }, []);

  const syncSettings = useCallback(() => {
    clearTimeout(settingsTimer.current);
    settingsTimer.current = setTimeout(async () => {
      if (!settingsLoaded.current) await loadSettings();
      if (!settingsLoaded.current) return;
      const z = zonesRef.current;
      Api.request('/api/me', {
        method: 'PUT',
        body: { from_tz: z.from, to_tz: z.to, from_label: city(z.from), to_label: city(z.to), dst_alerts: dstRef.current },
      }).catch(() => {});
    }, 400);
  }, [loadSettings]);

  const setDstAlerts = useCallback((on: boolean) => {
    dstRef.current = on;
    settingsLoaded.current = true;
    setDstAlertsRaw(on);
    markUsed();
    syncSettings();
  }, [markUsed, syncSettings]);

  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    const end = addDays(gridStart, 42);
    const start = wallTimeToUtc(calZone, { ...gridStart, hour: 0, minute: 0 }).getTime();
    const stop = wallTimeToUtc(calZone, { ...end, hour: 0, minute: 0 }).getTime();
    const cacheKey = `${calZone}:${start}`;
    const cached = readCache()[cacheKey];
    setItems(cached ? cached.list : []);
    try {
      const { items: list } = await Api.request<{ items: CalItem[] }>(`/api/events?start=${start}&end=${stop}`);
      if (seq !== loadSeq.current) return;
      setItems(list);
      writeCache(cacheKey, list);
      setLoadError(null);
    } catch (err) {
      if (seq !== loadSeq.current) return;
      setLoadError((err as Error).message + (cached ? ' Showing your last saved copy.' : ''));
    }
  }, [gridStart, calZone]);

  const start = useCallback(() => setStarted(true), []);

  // First start: open on today in the calendar's zone and fetch settings.
  useEffect(() => {
    if (!started || !app.ready) return;
    const t = todayIn(calZone);
    setShown((s) => (s.year === 2000 ? { year: t.year, month: t.month } : s));
    setSelected((s) => (s.year === 2000 ? t : s));
    loadSettings();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [started, app.ready]);

  // Reload whenever the visible weeks or the zone change.
  useEffect(() => {
    if (started && shown.year !== 2000) load();
  }, [started, shown, calZone, load]);

  useEffect(() => {
    if (!app.ready) return;
    setSlot(store.get(KEYS.calSlot) === 'from' ? 'from' : 'to');
    if (used()) syncSettings();
    Api.refreshSubscription();
  }, [app.ready, syncSettings]);

  // Zones changed on the converter: the server's reminders and alerts follow.
  const firstZones = useRef(true);
  useEffect(() => {
    if (!app.ready) return;
    if (firstZones.current) { firstZones.current = false; return; }
    if (used()) syncSettings();
  }, [app.ready, app.zones, syncSettings]);

  useEffect(() => {
    const onVisible = () => { if (!document.hidden && started) load(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [started, load]);

  const goTo = useCallback((d: Day) => {
    setSelected(d);
    setShown((s) => (s.year === d.year && s.month === d.month ? s : { year: d.year, month: d.month }));
  }, []);

  const focusInstant = useCallback((ms: number) => {
    setStarted(true);
    const w = wallTimeInZone(calZone, new Date(ms));
    goTo({ year: w.year, month: w.month, day: w.day });
  }, [calZone, goTo]);

  const shiftMonth = useCallback((n: number) => {
    const m = new Date(Date.UTC(shown.year, shown.month - 1 + n, 1));
    const next = { year: m.getUTCFullYear(), month: m.getUTCMonth() + 1 };
    const t = todayIn(calZone);
    setShown(next);
    setSelected(t.year === next.year && t.month === next.month ? t : { ...next, day: 1 });
  }, [shown, calZone]);

  const toggleZone = useCallback(() => {
    const next: Slot = slot === 'to' ? 'from' : 'to';
    store.set(KEYS.calSlot, next);
    setSlot(next);
    const t = todayIn(app.zones[next]);
    setSelected(t);
    setShown({ year: t.year, month: t.month });
  }, [slot, app.zones]);

  const value = useMemo<CalendarState>(() => ({
    started, start, items, loadError, shown, selected, calZone, otherZone, gridStart,
    load, goTo, focusInstant, shiftMonth, toggleZone, dstAlerts, setDstAlerts, markUsed, syncSettings,
  }), [started, start, items, loadError, shown, selected, calZone, otherZone, gridStart,
    load, goTo, focusInstant, shiftMonth, toggleZone, dstAlerts, setDstAlerts, markUsed, syncSettings]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export { todayIn, dateKey };
