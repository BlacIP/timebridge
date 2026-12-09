'use client';
import { useEffect, useState, type FormEvent } from 'react';
import { Sheet } from '../sheet';
import { useApp } from '../app-state';
import { useUI } from '../ui-state';
import { city, abbr } from '@/lib/zones';
import { DEFAULT_HOURS, hoursFor, toHM, fromHM } from '@/lib/planner';

/** Working hours for the two zones, saved on this device. */
export function HoursSheet() {
  const app = useApp();
  const ui = useUI();
  const open = ui.sheet?.name === 'hours';
  const zones = [app.zones.from, app.zones.to];
  const [rows, setRows] = useState<{ start: string; end: string }[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    setRows(zones.map((tz) => {
      const h = hoursFor(app.hours, tz);
      return { start: toHM(h.start), end: toHM(h.end) };
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const update = (i: number, key: 'start' | 'end', value: string) =>
    setRows((r) => r.map((row, j) => (j === i ? { ...row, [key]: value } : row)));

  function save(e: FormEvent) {
    e.preventDefault();
    const next = { ...app.hours };
    for (let i = 0; i < zones.length; i++) {
      const start = fromHM(rows[i]?.start), end = fromHM(rows[i]?.end);
      if (start == null || end == null || end <= start) {
        setError(`${city(zones[i])}: the end time must be after the start time.`);
        return;
      }
      next[zones[i]] = { start, end };
    }
    app.saveHours(next);
    ui.close();
  }

  const reset = () => setRows(zones.map(() => ({ start: toHM(DEFAULT_HOURS.start), end: toHM(DEFAULT_HOURS.end) })));

  return (
    <Sheet open={open} title="Working hours" onClose={ui.close} onSubmit={save}>
      <p className="text-[0.8125rem] faint">
        Used to check meeting times and suggest good ones. Saturdays and Sundays count as days off. Saved on this device.
      </p>
      {zones.map((tz, i) => (
        <fieldset key={tz} className="min-w-0">
          <legend className="mb-2 flex items-center gap-2 text-sm font-[650]">
            <span className={`dot ${i === 0 ? 'dot-from' : 'dot-to'} h-2 w-2`} />
            {city(tz)} <small className="text-[0.6875rem] font-[650] faint">{abbr(tz, new Date())}</small>
          </legend>
          <div className="grid grid-cols-2 gap-2.5">
            <label className="field">
              <span className="field-label">Starts</span>
              <input type="time" step={900} className="input" value={rows[i]?.start || ''} onChange={(e) => update(i, 'start', e.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">Ends</span>
              <input type="time" step={900} className="input" value={rows[i]?.end || ''} onChange={(e) => update(i, 'end', e.target.value)} />
            </label>
          </div>
        </fieldset>
      ))}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="mt-1 flex flex-col gap-2.5">
        <button type="submit" className="btn btn-primary">Save</button>
        <button type="button" className="btn-link self-center" onClick={reset}>Reset to 9 AM – 5 PM</button>
      </div>
    </Sheet>
  );
}
