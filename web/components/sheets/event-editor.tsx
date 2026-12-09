'use client';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { CalendarPlus, Trash2 } from 'lucide-react';
import { Sheet } from '../sheet';
import { useApp } from '../app-state';
import { useUI } from '../ui-state';
import { useCalendar, REMIND_OPTIONS, todayIn, type CalItem } from '../calendar-state';
import { AppleLogo } from '../icons';
import { city, abbr } from '@/lib/zones';
import { formatTime, formatDate, wallTimeToUtc, dateKey, hmKey, parseWall } from '@/lib/tz';
import { gcalUrl } from '@/lib/planner';
import * as Api from '@/lib/api';
import { track } from '@/lib/storage';

const remindValue = (v: number | null | undefined) => (v == null ? '' : String(v));

export function EventEditor() {
  const router = useRouter();
  const app = useApp();
  const ui = useUI();
  const cal = useCalendar();
  const sheet = ui.sheet?.name === 'event' ? ui.sheet : null;
  const editing: CalItem | null = sheet?.event || null;

  const [title, setTitle] = useState('');
  const [zone, setZone] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [repeat, setRepeat] = useState('none');
  const [remind, setRemind] = useState('15');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [apple, setApple] = useState(true);
  const titleRef = useRef<HTMLInputElement>(null);

  // Fill the form each time the sheet opens.
  useEffect(() => {
    if (!sheet) return;
    setApple(Api.isApple());
    setError('');
    if (sheet.event) {
      const ev = sheet.event;
      const [d, t] = ev.start_local.split('T');
      setTitle(ev.title); setZone(ev.tz); setDate(d); setTime(t); setRepeat(ev.repeat); setRemind(remindValue(ev.remind_min));
    } else {
      const base = cal.selected.year === 2000 ? todayIn(cal.calZone) : cal.selected;
      const w = sheet.preset?.wall || { ...base, hour: 9, minute: 0 };
      setTitle(''); setZone(sheet.preset?.tz || app.zones.from); setDate(dateKey(w)); setTime(hmKey(w));
      setRepeat('none'); setRemind('15');
      setTimeout(() => titleRef.current?.focus(), 50);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheet]);

  const zones = useMemo(
    () => [...new Set([app.zones.from, app.zones.to, editing?.tz].filter((z): z is string => !!z))],
    [app.zones, editing],
  );
  const wall = parseWall(date, time);
  const at = wall && zone ? wallTimeToUtc(zone, wall) : null;
  const others = zones.filter((z) => z !== zone);

  const draft = () => ({
    title: title.trim() || 'Meeting',
    start_local: `${date}T${time}`,
    tz: zone,
    repeat,
    remind_min: remind === '' ? null : Number(remind),
    duration_min: editing?.duration_min || 30,
  });
  const details = at
    ? [zone, ...others].map((z) => `${formatTime(z, at)} ${abbr(z, at)} in ${city(z)}`).join(' = ')
    : '';

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return setError('Give the event a title.');
    if (!at) return setError('Pick a date and a time.');
    const body = { ...draft(), title: title.trim() };
    setBusy(true);
    try {
      if (editing) await Api.request(`/api/events/${editing.id}`, { method: 'PUT', body });
      else await Api.request('/api/events', { method: 'POST', body });
      cal.markUsed();
      ui.close();
      cal.focusInstant(at.getTime());
      router.push('/calendar');
      cal.load();
      if (body.remind_min != null && (await Api.pushState()) !== 'on') {
        ui.notify('Saved. Turn on notifications in Settings to get the reminder.');
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!editing) return;
    const what = editing.repeat !== 'none' ? 'this repeating event (all of its days)' : 'this event';
    if (!confirm(`Delete ${what}?`)) return;
    try {
      await Api.request(`/api/events/${editing.id}`, { method: 'DELETE' });
      ui.close();
      cal.load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <Sheet open={!!sheet} title={editing ? 'Edit event' : 'New event'} onClose={ui.close} onSubmit={save}>
      <label className="field">
        <span className="field-label">Title</span>
        <input ref={titleRef} className="input" value={title} onChange={(e) => setTitle(e.target.value)}
          maxLength={120} placeholder="e.g. Standup" autoComplete="off" />
      </label>
      <div className="field">
        <span className="field-label" id="ev-zone-label">Meeting time is set in</span>
        <div className="seg" role="radiogroup" aria-labelledby="ev-zone-label">
          {zones.map((z) => (
            <button key={z} type="button" className="seg-btn" role="radio" aria-checked={z === zone} onClick={() => setZone(z)}>
              {city(z)} <small>{abbr(z, new Date())}</small>
            </button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        <label className="field">
          <span className="field-label">Date</span>
          <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">Time</span>
          <input type="time" className="input" value={time} onChange={(e) => setTime(e.target.value)} />
        </label>
      </div>
      <p className="min-h-[1.3em] text-sm muted" aria-live="polite">
        {at && others.map((z) => (
          <span key={z} className="block">
            = <strong className="font-[650] text-to">{formatTime(z, at)} {abbr(z, at)}</strong> in {city(z)} · {formatDate(z, at)}
          </span>
        ))}
      </p>
      <div className="grid grid-cols-2 gap-2.5">
        <label className="field">
          <span className="field-label">Repeat</span>
          <select className="input" value={repeat} onChange={(e) => setRepeat(e.target.value)}>
            <option value="none">Never</option>
            <option value="weekdays">Every weekday</option>
            <option value="daily">Every day</option>
            <option value="weekly">Every week</option>
          </select>
        </label>
        <label className="field">
          <span className="field-label">Remind me</span>
          <select className="input" value={remind} onChange={(e) => setRemind(e.target.value)}>
            {REMIND_OPTIONS.map(([v, l]) => <option key={l} value={remindValue(v)}>{l}</option>)}
          </select>
        </label>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="mt-1 flex flex-col gap-2.5">
        <button type="submit" className="btn btn-primary" disabled={busy}>Save</button>
        {at && (
          <div className="grid grid-cols-2 gap-2.5">
            <a className="btn btn-secondary px-3 text-sm" href={Api.icsUrl({ ...draft(), details })} target="_blank" rel="noopener"
              onClick={() => track('apple-calendar')}>
              {apple ? <AppleLogo className="text-ink" /> : <CalendarPlus />}{apple ? 'Apple Calendar' : 'Phone calendar'}
            </a>
            <a className="btn btn-secondary px-3 text-sm" target="_blank" rel="noopener" onClick={() => track('google-calendar')}
              href={gcalUrl({ ...draft(), details: `${details}\n\nAdded from TimeBridge` })}>
              <CalendarPlus />Google Calendar
            </a>
          </div>
        )}
        {editing && <button type="button" className="btn btn-danger" onClick={remove}><Trash2 />Delete event</button>}
      </div>
    </Sheet>
  );
}
