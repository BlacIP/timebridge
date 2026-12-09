'use client';
import { Plus, CloudOff } from 'lucide-react';
import { useApp } from '../app-state';
import { useUI } from '../ui-state';
import { useCalendar, todayIn, remindText, REPEAT_LABELS } from '../calendar-state';
import { abbr } from '@/lib/zones';
import { addDays, dateKey, wallTimeInZone, wallTimeToUtc, formatTime, formatDate, calendarDayDiff } from '@/lib/tz';

/** The selected day's events, each in both zones. */
export function AgendaCard() {
  const app = useApp();
  const ui = useUI();
  const cal = useCalendar();
  const tz = cal.calZone, other = cal.otherZone;
  const ready = app.ready && cal.shown.year !== 2000;

  const key = dateKey(cal.selected);
  const today = ready ? todayIn(tz) : null;
  const noon = ready ? wallTimeToUtc(tz, { ...cal.selected, hour: 12, minute: 0 }) : null;
  const dateText = noon ? formatDate(tz, noon) : '';
  const title = !today ? ' ' : key === dateKey(today) ? `Today · ${dateText}`
    : key === dateKey(addDays(today, 1)) ? `Tomorrow · ${dateText}` : dateText;

  const list = cal.items.filter((it) => dateKey(wallTimeInZone(tz, new Date(it.at))) === key);
  const now = Date.now();

  return (
    <section className="card" aria-label="Events on the selected day">
      <div className="card-head">
        <h2 className="card-title">{title}</h2>
        <button type="button" className="btn btn-sm btn-primary hidden pl-2.5 lg:inline-flex" onClick={() => ui.open({ name: 'event' })}>
          <Plus />New
        </button>
      </div>
      {cal.loadError && (
        <p className="mb-3 flex items-start gap-2 rounded-xl bg-surface-2 px-3 py-2.5 text-[0.8125rem] muted" role="status">
          <CloudOff className="mt-0.5 h-4 w-4 shrink-0 text-from" aria-hidden="true" />{cal.loadError}
        </p>
      )}
      {!list.length ? (
        <p className="py-3 text-sm faint">
          Nothing scheduled. Tap <strong className="muted">New</strong> to add a meeting.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {list.map((it) => {
            const at = new Date(it.at);
            const past = it.at + (it.duration_min || 0) * 60000 < now;
            const dd = other === tz ? 0 : calendarDayDiff(tz, other, at);
            const meta = [it.source === 'feed' ? it.feed_name || 'Calendar' : REPEAT_LABELS[it.repeat], remindText(it.remind_min)]
              .filter(Boolean).join(' · ');
            return (
              <li key={`${it.id}:${it.at}`}>
                <button type="button" className={`agenda-item${past ? ' is-past' : ''}${it.source === 'feed' ? ' is-feed' : ''}`}
                  onClick={() => ui.open(it.source === 'feed' ? { name: 'feed-event', item: it } : { name: 'event', event: it })}>
                  <span className="tnum flex min-w-[5.75rem] flex-col">
                    <span className="text-[0.9375rem] font-[650]">{formatTime(tz, at)}</span>
                    {other !== tz && (
                      <span className="whitespace-nowrap text-xs faint">
                        {formatTime(other, at)} {abbr(other, at)}
                        {dd !== 0 && <em className="ml-1 not-italic font-[650] text-to">{dd > 0 ? '+1d' : '−1d'}</em>}
                      </span>
                    )}
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate text-[0.9375rem] font-[550]">{it.title}</span>
                    <span className="text-xs faint">{meta}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
