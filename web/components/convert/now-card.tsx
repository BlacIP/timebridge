'use client';
import { ArrowDownUp, ArrowLeftRight, ChevronRight } from 'lucide-react';
import { useApp } from '../app-state';
import { useUI } from '../ui-state';
import { city, abbr, genericName } from '@/lib/zones';
import { formatTime, formatDate, zoneOffsetMs } from '@/lib/tz';

function offsetPhrase(diffMin: number) {
  const a = Math.abs(diffMin);
  const h = Math.floor(a / 60), m = a % 60;
  return m ? `${h}h ${m}m` : `${h} ${h === 1 ? 'hour' : 'hours'}`;
}

/** The two zones' current time. Tapping a zone opens the picker. */
export function NowCard() {
  const app = useApp();
  const { from, to } = app.zones;
  const now = app.now;
  const diffMin = app.ready ? (zoneOffsetMs(to, now) - zoneOffsetMs(from, now)) / 60000 : 0;
  const note = !app.ready ? ' '
    : diffMin === 0 ? `${city(to)} and ${city(from)} are on the same time right now`
      : `${city(to)} is ${offsetPhrase(diffMin)} ${diffMin > 0 ? 'ahead of' : 'behind'} ${city(from)} right now`;

  return (
    <section className="card overflow-hidden lg:col-span-12 lg:p-7" style={{ backgroundImage: 'var(--glow-from), var(--glow-to)' }}
      aria-label="Current time in both zones">
      <div className="grid lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] lg:items-center lg:gap-8">
        <ZoneClock slot="from" />
        <div className="relative flex items-center justify-center py-1.5 lg:self-stretch lg:py-0">
          <div className="absolute inset-x-0 top-1/2 h-px bg-line lg:inset-x-auto lg:inset-y-0 lg:left-1/2 lg:h-auto lg:w-px" />
          <button type="button" className="swap-btn relative" onClick={app.swap} aria-label="Swap the two zones" title="Swap">
            <ArrowDownUp className="lg:hidden" />
            <ArrowLeftRight className="hidden lg:block" />
          </button>
        </div>
        <ZoneClock slot="to" />
      </div>
      <p className="mt-4 rounded-xl bg-surface-2 px-3 py-2 text-center text-[0.8125rem] muted lg:mx-auto lg:mt-6 lg:w-fit lg:px-5">{note}</p>
    </section>
  );
}

function ZoneClock({ slot }: { slot: 'from' | 'to' }) {
  const app = useApp();
  const ui = useUI();
  const tz = app.zones[slot];
  const now = app.now;
  const ready = app.ready;
  const end = slot === 'to';

  return (
    <button type="button" onClick={() => ui.open({ name: 'picker', slot })}
      aria-label={`Change the ${slot === 'from' ? 'first' : 'second'} time zone, now ${ready ? city(tz) : ''}`}
      className={`-mx-2 flex w-[calc(100%+16px)] items-center gap-3 rounded-2xl px-2 py-2.5 text-left transition-colors hover:bg-surface-2
        lg:-m-4 lg:w-[calc(100%+32px)] lg:flex-col lg:gap-2 lg:p-4 ${end ? 'lg:items-end lg:text-right' : 'lg:items-start'}`}>
      <span className={`flex min-w-0 flex-col ${end ? 'lg:items-end' : ''}`}>
        <span className="flex items-center gap-2 text-base font-semibold lg:text-lg">
          <span className={`dot ${slot === 'from' ? 'dot-from' : 'dot-to'}`} aria-hidden="true" />
          {ready ? city(tz) : '—'}
          <span className={`chip ${slot === 'from' ? 'chip-from' : 'chip-to'}`}>{ready ? abbr(tz, now) : '—'}</span>
        </span>
        <span className="truncate pl-[18px] text-[0.8125rem] text-ink-3 lg:pl-0">{ready ? genericName(tz, now) : ' '}</span>
      </span>
      <span className={`ml-auto flex shrink-0 flex-col items-end lg:ml-0 ${end ? '' : 'lg:items-start'}`}>
        <span className="tnum whitespace-nowrap text-[2rem] font-light leading-[1.15] tracking-tight lg:text-[3.75rem] lg:font-extralight">
          {ready ? formatTime(tz, now) : '–:––'}
        </span>
        <span className="tnum text-[0.8125rem] muted lg:text-sm">{ready ? formatDate(tz, now) : ' '}</span>
      </span>
      <ChevronRight className="h-[18px] w-[18px] shrink-0 text-ink-3 lg:hidden" aria-hidden="true" />
    </button>
  );
}
