'use client';
import { useEffect, useMemo, useRef } from 'react';
import { Clock } from 'lucide-react';
import { useApp } from '../app-state';
import { useUI } from '../ui-state';
import { city } from '@/lib/zones';
import { wallTimeInZone } from '@/lib/tz';
import { verdict, timeline, suggestions } from '@/lib/planner';

/** Does the chosen time work for both sides, and which times would. */
export function MeetingFit({ className = '' }: { className?: string }) {
  const app = useApp();
  const ui = useUI();
  const { from, to } = app.zones;
  const wall = app.wall;
  const ready = app.ready && !!wall;
  const base = wall || (app.ready ? wallTimeInZone(from, app.now) : null);

  const v = useMemo(() => (ready ? verdict(app.hours, from, to, app.instant) : null), [ready, app.hours, from, to, app.instant]);
  const cols = useMemo(() => (base ? timeline(app.hours, from, to, base) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [app.hours, from, to, base?.year, base?.month, base?.day]);
  const sug = useMemo(() => (base ? suggestions(app.hours, from, to, base) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [app.hours, from, to, base?.year, base?.month, base?.day]);

  // Keep the selected hour in view; only move when the selection changes.
  const scroller = useRef<HTMLDivElement>(null);
  const lastKey = useRef('');
  const key = `${from}|${to}|${base?.year}-${base?.month}-${base?.day}|${wall?.hour ?? ''}`;
  useEffect(() => {
    const el = scroller.current;
    const col = el?.querySelector<HTMLElement>('.is-selected');
    if (!el || !col || key === lastKey.current) return;
    const left = col.offsetLeft - el.clientWidth / 2 + col.offsetWidth / 2;
    el.scrollTo({ left: Math.max(0, left), behavior: lastKey.current ? 'smooth' : 'auto' });
    lastKey.current = key;
  }, [key, cols]);

  return (
    <section className={`card ${className}`} aria-label="Does this time work for both sides">
      <div className="card-head">
        <h2 className="card-title">Meeting fit</h2>
        <button type="button" className="btn btn-sm btn-soft" onClick={() => ui.open({ name: 'hours' })}>
          <Clock />Working hours
        </button>
      </div>

      <div className="verdict flex items-start gap-3 rounded-2xl px-4 py-3" data-tone={v?.tone || 'good'} aria-live="polite">
        <span className="verdict-dot dot mt-1.5" aria-hidden="true" />
        <div className="min-w-0">
          <p className="verdict-title text-[0.9375rem] font-[650]">{v?.title || ' '}</p>
          {v?.lines.map((l) => <p key={l} className="text-[0.8125rem] muted">{l}</p>)}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] gap-2">
        <div className="grid max-w-[5.5rem] grid-rows-[32px_32px] items-center gap-y-[3px] text-xs font-semibold muted" aria-hidden="true">
          <span className="flex items-center gap-1.5 truncate"><span className="dot dot-from h-1.5 w-1.5 shadow-none" />{app.ready ? city(from) : ''}</span>
          <span className="flex items-center gap-1.5 truncate"><span className="dot dot-to h-1.5 w-1.5 shadow-none" />{app.ready ? city(to) : ''}</span>
        </div>
        <div className="tl-scroll" ref={scroller}>
          <div className="flex w-max gap-[3px] px-3.5" role="group" aria-label="Hours of the day in both zones. Tap one to pick it.">
            {cols.map((c) => {
              const sel = wall?.hour === c.hour;
              return (
                <button key={c.hour} type="button" className={`tl-col${sel ? ' is-selected' : ''}`} aria-label={c.aria}
                  aria-current={sel || undefined} onClick={() => app.pickTime(c.hour, 0)}>
                  <span className={`tl-cell tl-${c.fromStatus}`}>{c.fromLabel}</span>
                  <span className={`tl-cell tl-${c.toStatus}${c.newDay ? ' tl-newday' : ''}`}>{c.toLabel}</span>
                  <span className="tl-day">{c.dayLabel}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
      <div className="mt-2 flex gap-3.5 text-xs faint" aria-hidden="true">
        <span className="inline-flex items-center gap-1.5"><i className="tl-key tl-work" />Working</span>
        <span className="inline-flex items-center gap-1.5"><i className="tl-key tl-awake" />Awake</span>
        <span className="inline-flex items-center gap-1.5"><i className="tl-key tl-night" />Night</span>
      </div>

      <div className="divider my-4" />
      <h3 className="text-sm font-semibold">{sug?.title || 'Best times'}</h3>
      <p className="mt-0.5 text-[0.8125rem] muted">{sug?.note}</p>
      {!!sug?.picks.length && (
        <div className="mt-2.5 grid gap-2 lg:grid-cols-3">
          {sug.picks.map((p) => {
            const sel = wall?.hour === p.slot.hour && wall?.minute === p.slot.minute;
            return (
              <button key={p.slot.m} type="button" className={`sug${sel ? ' is-selected' : ''}`}
                onClick={() => app.pickTime(p.slot.hour, p.slot.minute)}>
                <span className="tnum text-[0.9375rem] font-semibold">
                  {p.from} <span className="mx-0.5 font-medium text-ink-3">=</span> {p.to}
                  {p.dayShift !== 0 && <small className="ml-1 text-[0.6875rem] font-[650] text-to">{p.dayShift > 0 ? '+1d' : '−1d'}</small>}
                </span>
                <span className="text-xs faint">{p.sub}</span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
