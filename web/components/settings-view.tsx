'use client';
/* Settings: notifications, calendars in and out, working hours, this
 * device (sync code, install, theme). */
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {
  Bell, CalendarClock, CalendarPlus, Clock, Copy, Check, RefreshCw, Trash2, Smartphone, Moon, Sun, KeyRound, Link2,
} from 'lucide-react';
import { useApp } from './app-state';
import { useUI } from './ui-state';
import { useCalendar, remindText } from './calendar-state';
import { AppleLogo } from './icons';
import { city } from '@/lib/zones';
import { fmtMin, hoursFor } from '@/lib/planner';
import * as Api from '@/lib/api';
import { copyText, track } from '@/lib/storage';

const PUSH_UI: Record<Api.PushState | 'loading', [string, string | null]> = {
  loading: ['Checking…', null],
  'needs-install': ['On iPhone, install TimeBridge to your Home Screen, open it from there, then turn reminders on.', 'Show me how'],
  unsupported: ['This browser can’t receive notifications.', null],
  'no-worker': ['Notifications need the installed or deployed app.', null],
  denied: ['Blocked. Allow notifications for TimeBridge in your device settings.', null],
  on: ['On. Reminders arrive even when TimeBridge is closed.', 'Turn off'],
  off: ['Off. Turn on to get meeting reminders.', 'Turn on'],
};

type Feed = { id: string; name: string; last_error?: string; event_count: number; remind_min: number | null; last_sync?: number };

function ago(ms?: number) {
  if (!ms) return 'not synced yet';
  const min = Math.round((Date.now() - ms) / 60000);
  if (min < 1) return 'synced just now';
  if (min < 60) return `synced ${min} min ago`;
  const h = Math.round(min / 60);
  return h < 24 ? `synced ${h} h ago` : `synced ${Math.round(h / 24)} d ago`;
}

function Section({ title, icon, children, className = '' }: { title: string; icon: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card break-inside-avoid ${className}`}>
      <div className="card-head">
        <h2 className="card-title flex items-center gap-3"><span className="settings-ico">{icon}</span>{title}</h2>
      </div>
      {children}
    </section>
  );
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className={`icon-btn${done ? ' is-done' : ''}`} aria-label={label} title={label}
      onClick={async () => { await copyText(text); setDone(true); setTimeout(() => setDone(false), 2000); }}>
      {done ? <Check /> : <Copy />}
    </button>
  );
}

export function SettingsView() {
  const app = useApp();
  const ui = useUI();
  const cal = useCalendar();
  const [apple, setApple] = useState(true);
  const [installed, setInstalled] = useState(true);
  const [token, setTokenText] = useState('');

  useEffect(() => {
    cal.start();
    setApple(Api.isApple());
    setInstalled(Api.isStandalone());
    setTokenText(Api.token());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ---------- Notifications ---------- */
  const [push, setPush] = useState<Api.PushState | 'loading'>('loading');
  const [pushBusy, setPushBusy] = useState(false);
  const renderPush = useCallback(async () => setPush(await Api.pushState().catch(() => 'unsupported' as const)), []);
  useEffect(() => {
    renderPush();
    const onVisible = () => { if (!document.hidden) renderPush(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [renderPush]);

  async function onPushButton() {
    if (push === 'needs-install') { ui.open({ name: 'install' }); return; }
    setPushBusy(true);
    try {
      if (push === 'on') await Api.disablePush();
      else {
        await Api.enablePush();
        cal.markUsed();
        cal.syncSettings();
      }
    } catch (err) {
      ui.notify((err as Error).message, 'error');
    } finally {
      setPushBusy(false);
      renderPush();
    }
  }

  async function sendTest() {
    try {
      const r = await Api.request<{ sent: number }>('/api/test-push', { method: 'POST' });
      ui.notify(r.sent ? `Test sent to ${r.sent} device${r.sent > 1 ? 's' : ''}.` : 'No device received it. Try turning notifications off and on.');
    } catch (err) {
      ui.notify((err as Error).message, 'error');
    }
  }

  /* ---------- Subscribed calendars ---------- */
  const [feeds, setFeeds] = useState<Feed[] | null>(null);
  const [feedsError, setFeedsError] = useState('');
  const [feedBusy, setFeedBusy] = useState<string | null>(null);
  const loadFeeds = useCallback(async () => {
    try {
      setFeeds((await Api.request<{ feeds: Feed[] }>('/api/feeds')).feeds);
      setFeedsError('');
    } catch (err) {
      setFeedsError((err as Error).message);
    }
  }, []);
  useEffect(() => {
    loadFeeds();
    document.addEventListener('tb:feeds', loadFeeds);
    return () => document.removeEventListener('tb:feeds', loadFeeds);
  }, [loadFeeds]);

  async function feedAction(id: string, act: 'sync' | 'remove') {
    if (act === 'remove' && !confirm('Unsubscribe from this calendar? Its events and reminders will be removed from TimeBridge.')) return;
    setFeedBusy(`${act}:${id}`);
    try {
      if (act === 'remove') await Api.request(`/api/feeds/${id}`, { method: 'DELETE' });
      else await Api.request(`/api/feeds/${id}/sync`, { method: 'POST' });
      await loadFeeds();
      cal.load();
    } catch (err) {
      ui.notify((err as Error).message, 'error');
    } finally {
      setFeedBusy(null);
    }
  }

  /* ---------- Calendar subscription (Apple Calendar, Outlook, Google "From URL") ---------- */
  const [calsub, setCalsub] = useState<string | null>(null);
  const [calsubBusy, setCalsubBusy] = useState(false);
  useEffect(() => {
    Api.request<{ token: string | null }>('/api/calendar-link').then(({ token: t }) => setCalsub(t)).catch(() => {});
  }, []);
  async function makeCalsub(reset: boolean) {
    if (reset && !confirm('Make a new link? Calendars subscribed with the old link stop updating, and you’ll need to subscribe again.')) return;
    setCalsubBusy(true);
    try {
      const { token: t } = await Api.request<{ token: string }>('/api/calendar-link', { method: 'POST', body: reset ? { reset: true } : {} });
      cal.markUsed();
      setCalsub(t);
      if (reset) ui.notify('New link ready. Subscribe again with it.');
    } catch (err) {
      ui.notify((err as Error).message, 'error');
    } finally {
      setCalsubBusy(false);
    }
  }
  const calsubUrl = calsub ? Api.calendarFeedUrl(calsub) : '';

  /* ---------- Sync code ---------- */
  const [code, setCode] = useState('');
  function applyCode(e: FormEvent) {
    e.preventDefault();
    const c = code.trim();
    if (!c || c === Api.token()) return;
    if (!confirm('Switch this device to that calendar? Events made on this device under the old code stay with the old code.')) return;
    try {
      Api.setToken(c);
      cal.markUsed();
      location.reload();
    } catch (err) {
      ui.notify((err as Error).message, 'error');
    }
  }

  const [pushText, pushAction] = PUSH_UI[push];
  const { from, to } = app.zones;
  const hoursLine = (tz: string) => {
    const h = hoursFor(app.hours, tz);
    return `${city(tz)} ${fmtMin(h.start)} – ${fmtMin(h.end)}`;
  };

  return (
    <div className="flex flex-col gap-4 lg:block lg:columns-2 lg:gap-6 lg:[&>*]:mb-6">
      <Section title="Notifications" icon={<Bell />}>
        <div className="group">
          <div className="row">
            <div className="min-w-0">
              <p className="row-title">Reminders on this device</p>
              <p className={`row-sub${push === 'on' ? ' !text-to' : ''}`}>{pushText}</p>
            </div>
            {pushAction && (
              <button type="button" className="btn btn-sm btn-soft shrink-0" onClick={onPushButton} disabled={pushBusy}>{pushAction}</button>
            )}
          </div>
          {push === 'on' && (
            <div className="row">
              <p className="row-sub">Check that notifications arrive on this device.</p>
              <button type="button" className="btn btn-sm btn-secondary shrink-0" onClick={sendTest}>Send a test</button>
            </div>
          )}
          <label className="row cursor-pointer">
            <span className="min-w-0">
              <span className="row-title block">Clock-change alerts</span>
              <span className="row-sub block">
                A heads-up 3 days before {app.ready ? `${city(from)} or ${city(to)}` : 'either zone'} changes its clocks
              </span>
            </span>
            <input type="checkbox" className="switch" role="switch" checked={cal.dstAlerts}
              onChange={(e) => cal.setDstAlerts(e.target.checked)} />
          </label>
        </div>
      </Section>

      <Section title={apple ? 'Show in Apple Calendar' : 'Show in your calendar app'} icon={apple ? <AppleLogo className="h-[17px] w-[17px]" /> : <CalendarPlus />}>
        <p className="text-[0.8125rem] faint">
          {apple
            ? 'Your TimeBridge events appear in Apple Calendar on your iPhone, iPad and Mac, with their reminders, and follow along when you change them here.'
            : 'Your TimeBridge events appear in Google Calendar, Outlook or Apple Calendar, with their reminders, and follow along when you change them here.'}
        </p>
        {!calsub ? (
          <button type="button" className="btn btn-secondary mt-3.5 w-full" onClick={() => makeCalsub(false)} disabled={calsubBusy}>
            {apple ? <AppleLogo className="text-ink" /> : <Link2 />}{apple ? 'Set up Apple Calendar' : 'Get calendar link'}
          </button>
        ) : (
          <div className="mt-3.5 flex flex-col gap-3">
            {apple && (
              <a className="btn btn-primary" href={calsubUrl.replace(/^https?:/, 'webcal:')} onClick={() => track('apple-calendar-subscribe')}>
                <AppleLogo />Subscribe in Apple Calendar
              </a>
            )}
            <p className="text-[0.8125rem] faint">
              Google Calendar: on a computer, <strong className="muted">Other calendars → + → From URL</strong> and paste this link.
              Outlook: <strong className="muted">Add calendar → Subscribe from web</strong>.
            </p>
            <div className="flex items-center gap-2">
              <code className="code-box">{calsubUrl}</code>
              <CopyButton text={calsubUrl} label="Copy calendar link" />
            </div>
            <p className="text-[0.8125rem] faint">
              Anyone with this link can see your TimeBridge events (not edit them). Events from subscribed Google calendars
              aren’t included, because they’re already in that calendar.
            </p>
            <button type="button" className="btn-link" onClick={() => makeCalsub(true)} disabled={calsubBusy}>
              Replace link (the old one stops working)
            </button>
          </div>
        )}
      </Section>

      <Section title="Subscribed calendars" icon={<CalendarClock />}>
        <ul className="flex flex-col gap-2">
          {feedsError && <li className="text-[0.8125rem] faint">{feedsError}</li>}
          {feeds && !feeds.length && !feedsError && (
            <li className="text-[0.8125rem] faint">None yet. Subscribe to see your work meetings here in both time zones.</li>
          )}
          {feeds?.map((f) => (
            <li key={f.id} className="flex items-center gap-2.5 rounded-xl bg-surface-2 px-3 py-2.5">
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="row-title text-sm">{f.name}</span>
                <span className={`row-sub${f.last_error ? ' !text-[var(--red)]' : ''}`}>
                  {f.last_error || `${f.event_count} upcoming · ${remindText(f.remind_min).toLowerCase()} · ${ago(f.last_sync)}`}
                </span>
              </span>
              <button type="button" className={`icon-btn${feedBusy === `sync:${f.id}` ? ' is-spinning' : ''}`} aria-label="Sync now" title="Sync now"
                disabled={!!feedBusy} onClick={() => feedAction(f.id, 'sync')}><RefreshCw /></button>
              <button type="button" className="icon-btn" aria-label="Unsubscribe" title="Unsubscribe"
                disabled={!!feedBusy} onClick={() => feedAction(f.id, 'remove')}><Trash2 /></button>
            </li>
          ))}
        </ul>
        <button type="button" className="btn btn-secondary mt-3.5 w-full" onClick={() => ui.open({ name: 'feed' })}>
          <CalendarPlus />Subscribe to Google Calendar
        </button>
      </Section>

      <Section title="Meeting planning" icon={<Clock />}>
        <div className="row !py-0">
          <div className="min-w-0">
            <p className="row-title">Working hours</p>
            <p className="row-sub">{app.ready ? `${hoursLine(from)} · ${hoursLine(to)}` : ' '}</p>
          </div>
          <button type="button" className="btn btn-sm btn-soft shrink-0" onClick={() => ui.open({ name: 'hours' })}>Change</button>
        </div>
      </Section>

      <Section title="This device" icon={<Smartphone />}>
        <div className="group">
          {!installed && (
            <div className="row">
              <div className="min-w-0">
                <p className="row-title">Install the app</p>
                <p className="row-sub">Opens like an app on your phone or computer, works offline, gets reminders.</p>
              </div>
              <button type="button" className="btn btn-sm btn-soft shrink-0" onClick={() => ui.open({ name: 'install' })}>Install</button>
            </div>
          )}
          <div className="row">
            <div className="min-w-0">
              <p className="row-title">Appearance</p>
              <p className="row-sub">{app.theme === 'dark' ? 'Dark' : 'Light'} theme</p>
            </div>
            <div className="seg shrink-0 flex-nowrap" role="radiogroup" aria-label="Theme">
              {([['dark', 'Dark', Moon], ['light', 'Light', Sun]] as const).map(([t, label, Icon]) => (
                <button key={t} type="button" role="radio" aria-checked={app.theme === t} className="seg-btn flex min-h-9 items-center gap-1.5 px-3"
                  onClick={() => app.setTheme(t)}>
                  <Icon className="h-4 w-4" aria-hidden="true" />{label}
                </button>
              ))}
            </div>
          </div>
          <details className="py-3.5 [&[open]>summary]:mb-3">
            <summary className="flex cursor-pointer list-none items-center gap-2 row-title">
              <KeyRound className="h-4 w-4 text-from" aria-hidden="true" />Use your calendar on another device
            </summary>
            <p className="mb-3 text-[0.8125rem] faint">
              Copy this sync code, then paste it into TimeBridge on your other phone or computer. Keep it private: anyone with it can
              see your calendar.
            </p>
            <div className="mb-2.5 flex items-center gap-2">
              <code className="code-box">{token || '—'}</code>
              <CopyButton text={token} label="Copy sync code" />
            </div>
            <form className="flex items-center gap-2" onSubmit={applyCode}>
              <input className="input min-h-10 flex-1 py-2 text-sm" value={code} onChange={(e) => setCode(e.target.value)}
                placeholder="Paste a code from another device" aria-label="Sync code from another device"
                autoComplete="off" autoCapitalize="off" spellCheck={false} />
              <button type="submit" className="btn btn-sm btn-soft">Use</button>
            </form>
          </details>
        </div>
      </Section>

      <p className="px-1 text-center text-xs faint lg:col-span-2">Daylight saving handled automatically · Converter works offline</p>
    </div>
  );
}
