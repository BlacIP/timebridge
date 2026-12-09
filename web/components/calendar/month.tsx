'use client';
import { useMemo } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useApp } from '../app-state';
import { useCalendar, todayIn, type CalItem } from '../calendar-state';
import { city, abbr } from '@/lib/zones';
import { addDays, dateKey, wallTimeInZone, formatTime } from '@/lib/tz';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function MonthCard() {
  const app = useApp();
  const cal = useCalendar();
  const tz = cal.calZone;
  const ready = app.ready && cal.shown.year !== 2000;

  const byDay = useMemo(() => {
    const map = new Map<string, CalItem[]>();
    for (const it of cal.items) {
      const k = dateKey(wallTimeInZone(tz, new Date(it.at)));
      map.set(k, [...(map.get(k) || []), it]);
    }
    return map;
  }, [cal.items, tz]);

  const today = ready ? dateKey(todayIn(tz)) : '';
  const sel = dateKey(cal.selected);
  const monthName = new Date(Date.UTC(cal.shown.year, cal.shown.month - 1, 1))
    .toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

  return (
    <section className="card lg:overflow-hidden lg:p-0" aria-label="Month">
      <div className="mb-3 flex items-center gap-1.5 lg:mb-0 lg:px-6 lg:py-5">
        <h2 className="flex-1 text-center text-base font-[650] tracking-tight lg:order-first lg:text-left lg:text-xl">{ready ? monthName : ' '}</h2>
        <button type="button" className="round-btn order-first lg:order-none" onClick={() => cal.shiftMonth(-1)} aria-label="Previous month"><ChevronLeft /></button>
        <button type="button" className="round-btn" onClick={() => cal.shiftMonth(1)} aria-label="Next month"><ChevronRight /></button>
        <button type="button" className="btn btn-sm btn-secondary ml-1" onClick={() => cal.goTo(todayIn(tz))}>Today</button>
      </div>

      <div className="grid grid-cols-7" aria-hidden="true">
        {WEEKDAYS.map((d) => <span key={d} className="eyebrow pb-1.5 text-center lg:px-2 lg:pb-2 lg:text-left">{d}</span>)}
      </div>
      <div className="grid grid-cols-7 gap-0.5 lg:gap-0 lg:[&>*:not(:nth-child(7n+1))]:border-l lg:[&>*]:border-line">
        {ready && Array.from({ length: 42 }, (_, i) => {
          const d = addDays(cal.gridStart, i);
          const k = dateKey(d);
          const list = byDay.get(k) || [];
          const cls = ['cal-day'];
          if (d.month !== cal.shown.month) cls.push('is-out');
          if (k === today) cls.push('is-today');
          if (k === sel) cls.push('is-selected');
          const label = new Date(Date.UTC(d.year, d.month - 1, d.day))
            .toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' })
            + (list.length ? `, ${list.length} event${list.length > 1 ? 's' : ''}` : '');
          return (
            <button key={k} type="button" className={cls.join(' ')} aria-label={label} aria-pressed={k === sel} onClick={() => cal.goTo(d)}>
              <span className="cal-num">{d.day}</span>
              <span className="cal-dots">{list.slice(0, 3).map((it) => <i key={`${it.id}:${it.at}`} />)}</span>
              <span className="cal-evs">
                {list.slice(0, 3).map((it) => (
                  <span key={`${it.id}:${it.at}`} className={`cal-ev${it.source === 'feed' ? ' is-feed' : ''}`}>
                    <b>{formatTime(tz, new Date(it.at)).replace(':00', '').replace(' ', '').toLowerCase()}</b>{it.title}
                  </span>
                ))}
                {list.length > 3 && <span className="cal-more">+{list.length - 3} more</span>}
              </span>
            </button>
          );
        })}
      </div>

      <p className="mt-2.5 text-center text-xs faint lg:my-4">
        Days and times in{' '}
        <button type="button" className="border-0 border-b border-dashed border-ink-3 bg-transparent p-0 font-semibold text-ink-2 hover:border-from hover:text-from"
          onClick={cal.toggleZone} title="Switch zone">
          {app.ready ? `${city(tz)} time (${abbr(tz, app.now)})` : '—'}
        </button>
      </p>
    </section>
  );
}

