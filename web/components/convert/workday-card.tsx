'use client';
import { useMemo } from 'react';
import { Clock } from 'lucide-react';
import { useApp } from '../app-state';
import { useUI } from '../ui-state';
import { city } from '@/lib/zones';
import { wallTimeInZone } from '@/lib/tz';
import { glance, type GlanceSide } from '@/lib/planner';

const shiftLabel = (d: number) => (d > 0 ? '+1 day' : d < 0 ? '−1 day' : '');

/** When each side's workday falls in the other side's time, and whether they overlap. */
export function WorkdayCard({ className = '' }: { className?: string }) {
  const app = useApp();
  const ui = useUI();
  const { from, to } = app.zones;
  const base = app.wall || (app.ready ? wallTimeInZone(from, app.now) : null);
  const g = useMemo(() => (base ? glance(app.hours, from, to, base) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [app.hours, from, to, base?.year, base?.month, base?.day]);

  return (
    <section className={`card ${className}`} aria-label="Workday at a glance">
      <div className="card-head">
        <div className="min-w-0">
          <h2 className="card-title">Workday at a glance</h2>
          <p className="tnum text-xs faint">{g ? g.date : ' '}</p>
        </div>
        <button type="button" className="btn btn-sm btn-soft" onClick={() => ui.open({ name: 'hours' })}>
          <Clock />Change hours
        </button>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        {g ? g.sides.map((s, i) => <Side key={s.tz} side={s} tone={i === 0 ? 'from' : 'to'} />)
          : [0, 1].map((i) => <div key={i} className="h-[7.5rem] rounded-2xl bg-surface-2" />)}
      </div>

      {g && (
        <div className="verdict mt-3 rounded-2xl px-4 py-3" data-tone={g.overlap.length ? 'good' : g.closest ? 'meh' : 'bad'} aria-live="polite">
          {g.overlap.length > 0 ? (
            <>
              <p className="verdict-title text-[0.9375rem] font-[650]">Both at work</p>
              <ul className="mt-1 grid gap-1">
                {g.overlap.map((w) => (
                  <li key={w.from}>
                    <button type="button" className="tnum text-left text-[0.875rem] underline-offset-2 hover:underline"
                      onClick={() => app.pickTime(w.hour, w.minute)}>
                      <b className="font-[650]">{w.from} – {w.fromEnd}</b> in {city(from)}
                      <span className="muted"> = {w.to} – {w.toEnd} in {city(to)}</span>
                      {w.toShift !== 0 && <span className="ml-1.5 text-[0.6875rem] font-[650] text-to">{shiftLabel(w.toShift)}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <>
              <p className="verdict-title text-[0.9375rem] font-[650]">No shared working hours</p>
              {g.closest ? (
                <button type="button" className="tnum mt-1 text-left text-[0.875rem] underline-offset-2 hover:underline"
                  onClick={() => app.pickTime(g.closest!.hour, g.closest!.minute)}>
                  Closest: <b className="font-[650]">{g.closest.from} {city(from)}</b> = {g.closest.to} {city(to)}
                  {g.closest.toShift !== 0 && <span className="ml-1.5 text-[0.6875rem] font-[650] text-to">{shiftLabel(g.closest.toShift)}</span>}
                  <span className="block text-[0.8125rem] muted">{g.closest.sub}</span>
                </button>
              ) : (
                <p className="mt-1 text-[0.8125rem] muted">{g.sides.every((s) => s.dayOff) ? 'It’s the weekend for both sides.' : 'It’s the weekend for one side.'} Pick a weekday to find a time.</p>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}

function Side({ side, tone }: { side: GlanceSide; tone: 'from' | 'to' }) {
  const shift = side.endShift || side.startShift;
  return (
    <div className="rounded-2xl border border-line bg-surface-2 px-4 py-3">
      <p className="flex items-center gap-2 text-[0.8125rem] font-[650]">
        <span className={`dot dot-${tone} h-2 w-2`} aria-hidden="true" />
        {city(side.tz)} {side.dayOff ? 'is off' : 'works'}
      </p>
      {side.dayOff ? (
        <p className="mt-1 text-[0.9375rem] font-[650]">It’s {side.dayOff} there</p>
      ) : (
        <>
          <p className="tnum mt-1 text-[1.0625rem] font-[650]">
            {side.hours} <span className="text-[0.8125rem] font-[550] faint">{side.abbr}</span>
          </p>
          <p className="mt-2 text-xs faint">For {city(side.other)}:</p>
          <p className="tnum text-[0.9375rem] font-[550]">
            {side.otherStart} – {side.otherEnd}
            {shift !== 0 && <span className={`ml-1.5 text-[0.6875rem] font-[650] ${tone === 'from' ? 'text-to' : 'text-from'}`}>{shiftLabel(shift)}</span>}
          </p>
          <p className="text-xs muted">{side.partOfDay[0].toUpperCase() + side.partOfDay.slice(1)} in {city(side.other)}</p>
        </>
      )}
    </div>
  );
}
