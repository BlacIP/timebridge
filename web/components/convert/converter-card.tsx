'use client';
import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { Bell, Copy, Check, Link2, CalendarPlus } from 'lucide-react';
import { useApp } from '../app-state';
import { useUI } from '../ui-state';
import { AppleLogo } from '../icons';
import { city, abbr } from '@/lib/zones';
import { formatTime, formatDate, calendarDayDiff } from '@/lib/tz';
import { conversionLine, gcalUrl, shareUrl, MEETING_MIN } from '@/lib/planner';
import * as Api from '@/lib/api';
import { copyText, track } from '@/lib/storage';

// Clicking a date or time field opens the browser's picker while keeping it typeable.
const openPicker = (e: MouseEvent<HTMLInputElement>) => {
  try { e.currentTarget.showPicker?.(); } catch { /* already open, or gesture rules */ }
};

function useFlash(): [boolean, () => void] {
  const [on, setOn] = useState(false);
  const t = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(t.current), []);
  return [on, () => { setOn(true); clearTimeout(t.current); t.current = setTimeout(() => setOn(false), 2000); }];
}

/** Convert a specific time, in either direction, and pass it on. */
export function ConverterCard() {
  const app = useApp();
  const ui = useUI();
  const { from, to } = app.zones;
  const at = app.instant;
  const ready = app.ready && !!app.wall;
  const [copied, flashCopied] = useFlash();
  const [shared, flashShared] = useFlash();
  const [apple, setApple] = useState(true);
  useEffect(() => setApple(Api.isApple()), []);

  const dayDiff = ready ? calendarDayDiff(from, to, at) : 0;
  const side = (tz: string) => `${formatTime(tz, at)} ${abbr(tz, at)} (${city(tz)}, ${formatDate(tz, at)})`;

  async function copy() {
    if (!ready) return;
    await copyText(`${side(from)} → ${side(to)}`);
    flashCopied();
  }

  async function share() {
    if (!ready) return;
    const url = shareUrl(from, to, app.date, app.time);
    const text = `Meeting time: ${conversionLine(from, to, at)}`;
    track('share-link');
    // Phones get the system share sheet; computers get the link copied.
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      try {
        await navigator.share({ title: 'Meeting time', text, url });
        return;
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
      }
    }
    await copyText(`${text}\n${url}`);
    flashShared();
  }

  const ev = { title: 'Meeting', start_local: `${app.date}T${app.time}`, tz: from, duration_min: MEETING_MIN };
  const line = ready ? conversionLine(from, to, at) : '';

  return (
    <section className="card h-full" aria-label="Convert a specific time">
      <div className="card-head">
        <h2 className="card-title">Convert a time</h2>
        <span className="eyebrow">{ready ? `${abbr(from, at)} → ${abbr(to, at)}` : ''}</span>
      </div>

      {app.sharedNote && (
        <p className="mb-3.5 rounded-xl bg-from-soft px-3 py-2 text-[0.8125rem] font-semibold text-from" role="status">{app.sharedNote}</p>
      )}

      <label className="field">
        <span className="field-label">Date in {city(from)}</span>
        <input type="date" className="input" value={app.date} onChange={(e) => app.setDate(e.target.value)} onClick={openPicker} />
      </label>

      <div className="mt-3.5 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-2">
        <label className="field">
          <span className="field-label"><span className="dot dot-from h-2 w-2 shadow-none" />{city(from)}</span>
          <input type="time" className="input input-time input-from" value={app.time}
            onChange={(e) => app.setTime(e.target.value)} onClick={openPicker} aria-label={`Time in ${city(from)}`} />
        </label>
        <span className="pb-4 text-lg font-semibold text-ink-3" aria-hidden="true">=</span>
        <label className="field">
          <span className="field-label"><span className="dot dot-to h-2 w-2 shadow-none" />{city(to)}</span>
          <input type="time" className="input input-time input-to" value={app.toTime}
            onChange={(e) => app.setToTime(e.target.value)} onClick={openPicker} aria-label={`Time in ${city(to)}`} />
        </label>
      </div>

      <p className="mt-3 flex min-h-6 items-center justify-center gap-2 text-sm muted" aria-live="polite">
        {ready && <>{formatDate(to, at)} · {abbr(to, at)} in {city(to)}</>}
        {dayDiff !== 0 && <span className="badge">{dayDiff > 0 ? '+1 day' : '−1 day'}</span>}
      </p>

      <div className="mt-4 grid grid-cols-3 gap-2">
        <button type="button" className="tile" disabled={!ready}
          onClick={() => app.wall && ui.open({ name: 'event', preset: { wall: app.wall, tz: from } })}>
          <Bell />Remind me
        </button>
        <button type="button" className={`tile${copied ? ' is-done' : ''}`} onClick={copy} disabled={!ready}>
          {copied ? <Check /> : <Copy />}{copied ? 'Copied' : 'Copy'}
        </button>
        <button type="button" className={`tile${shared ? ' is-done' : ''}`} onClick={share} disabled={!ready}>
          {shared ? <Check /> : <Link2 />}{shared ? 'Link copied' : 'Share link'}
        </button>
      </div>

      <p className="eyebrow mb-2 mt-4">Add to calendar</p>
      <div className="grid grid-cols-2 gap-2">
        <a className="btn btn-secondary min-h-11 px-2 text-sm" target="_blank" rel="noopener" onClick={() => track('google-calendar')}
          href={ready ? gcalUrl({ ...ev, details: `${line}\n\nPlanned with TimeBridge` }) : undefined}>
          <CalendarPlus />Google
        </a>
        <a className="btn btn-secondary min-h-11 px-2 text-sm" target="_blank" rel="noopener" onClick={() => track('apple-calendar')}
          href={ready ? Api.icsUrl({ ...ev, remind_min: 15, details: line }) : undefined}>
          {apple ? <AppleLogo className="text-ink" /> : <CalendarPlus />}{apple ? 'Apple' : 'Other calendar'}
        </a>
      </div>
    </section>
  );
}
