'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Sheet } from '../sheet';
import { useUI } from '../ui-state';
import { useCalendar, REMIND_OPTIONS } from '../calendar-state';
import * as Api from '@/lib/api';

/** Subscribe to a Google (or Outlook, iCloud) calendar by its secret iCal address. */
export function FeedForm() {
  const ui = useUI();
  const cal = useCalendar();
  const open = ui.sheet?.name === 'feed';
  const [url, setUrl] = useState('');
  const [name, setName] = useState('Work');
  const [remind, setRemind] = useState('15');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const urlRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setUrl(''); setName('Work'); setRemind('15'); setError('');
    setTimeout(() => urlRef.current?.focus(), 50);
  }, [open]);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!url.trim()) return setError('Paste the secret iCal address first.');
    setBusy(true);
    try {
      await Api.request('/api/feeds', {
        method: 'POST', body: { url: url.trim(), name: name.trim(), remind_min: remind === '' ? null : Number(remind) },
      });
      cal.markUsed();
      cal.syncSettings();
      ui.close();
      document.dispatchEvent(new Event('tb:feeds'));
      cal.load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={open} title="Subscribe to Google Calendar" onClose={ui.close} onSubmit={save}>
      <ol className="steps">
        <li>On a computer, open <strong>Google Calendar</strong>, then the gear icon, then <strong>Settings</strong>.</li>
        <li>Under <strong>Settings for my calendars</strong>, click your calendar, then <strong>Integrate calendar</strong>.</li>
        <li>Copy the <strong>Secret address in iCal format</strong> and paste it below.</li>
        <li>Meetings appear here in both time zones, with reminders. Changes sync about every 15 minutes.</li>
      </ol>
      <p className="text-[0.8125rem] faint">
        Work account and no secret address? Your admin may have turned it off. Outlook (“Publish calendar”, ICS link) and
        iCloud public links work too.
      </p>
      <label className="field">
        <span className="field-label">Secret iCal address</span>
        <input ref={urlRef} type="url" className="input" value={url} onChange={(e) => setUrl(e.target.value)}
          placeholder="https://calendar.google.com/calendar/ical/…/basic.ics" autoComplete="off" autoCapitalize="off" spellCheck={false} />
      </label>
      <div className="grid grid-cols-2 gap-2.5">
        <label className="field">
          <span className="field-label">Name</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="off" />
        </label>
        <label className="field">
          <span className="field-label">Remind me</span>
          <select className="input" value={remind} onChange={(e) => setRemind(e.target.value)}>
            {REMIND_OPTIONS.map(([v, l]) => <option key={l} value={v == null ? '' : String(v)}>{l}</option>)}
          </select>
        </label>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button type="submit" className="btn btn-primary mt-1" disabled={busy}>{busy ? 'Checking calendar…' : 'Subscribe'}</button>
    </Sheet>
  );
}
