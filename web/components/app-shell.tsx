'use client';
/* The frame around every page: header, navigation (bottom tab bar on
 * phones, top bar on desktop), messages, pull to refresh, the service
 * worker, and the sheets that any page can open. */
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeftRight, CalendarDays, Settings, Moon, Sun, MonitorDown, RefreshCw, X } from 'lucide-react';
import { BrandMark, PhoneDownload } from './icons';
import { useApp } from './app-state';
import { useUI } from './ui-state';
import { useCalendar } from './calendar-state';
import { abbr } from '@/lib/zones';
import { zoneOffsetMs, pad } from '@/lib/tz';
import { isStandalone } from '@/lib/api';
import { track } from '@/lib/storage';
import { ZonePicker } from './sheets/zone-picker';
import { InstallSheet } from './sheets/install';
import { EventEditor } from './sheets/event-editor';
import { FeedEventSheet } from './sheets/feed-event';
import { FeedForm } from './sheets/feed-form';
import { HoursSheet } from './sheets/hours';

const NAV = [
  { href: '/', label: 'Convert', Icon: ArrowLeftRight },
  { href: '/calendar', label: 'Calendar', Icon: CalendarDays },
  { href: '/settings', label: 'Settings', Icon: Settings },
];

function utcLabel(offsetMin: number) {
  const sign = offsetMin < 0 ? '−' : '+';
  const a = Math.abs(offsetMin);
  const h = Math.floor(a / 60), m = a % 60;
  return `UTC${sign}${h}${m ? `:${pad(m)}` : ''}`;
}

type InstallPrompt = Event & { prompt(): void; userChoice: Promise<{ outcome: string }> };

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const app = useApp();
  const ui = useUI();
  const cal = useCalendar();
  const [installed, setInstalled] = useState(true);
  const [installPrompt, setInstallPrompt] = useState<InstallPrompt | null>(null);

  const current = (href: string) => (href === '/' ? pathname === '/' : pathname.startsWith(href));
  const onCalendar = pathname.startsWith('/calendar');

  /* ---------- Install ---------- */
  useEffect(() => {
    setInstalled(isStandalone());
    const onPrompt = (e: Event) => { e.preventDefault(); setInstallPrompt(e as InstallPrompt); };
    const onInstalled = () => { setInstalled(true); ui.close(); track('app-installed'); };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ---------- Opening a day from a notification ---------- */
  const focusRef = useRef(cal.focusInstant);
  focusRef.current = cal.focusInstant;
  useEffect(() => {
    // Older notifications point at /?view=calendar&at=…; newer ones at /calendar?at=…
    const open = (href: string) => {
      const url = new URL(href, location.href);
      const toCalendar = url.searchParams.get('view') === 'calendar' || url.pathname.startsWith('/calendar');
      if (!toCalendar) return false;
      const at = Number(url.searchParams.get('at'));
      if (at) focusRef.current(at);
      router.replace('/calendar');
      return true;
    };
    if (location.search.includes('view=calendar') || (location.pathname.startsWith('/calendar') && location.search.includes('at='))) {
      open(location.href);
    }
    if (!('serviceWorker' in navigator)) return;
    const onMessage = (ev: MessageEvent) => {
      if (ev.data?.type === 'open-url') open(ev.data.url);
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [router]);

  /* ---------- Service worker (production builds only) ---------- */
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    // When an updated worker takes over, reload once so the page shows the new build.
    let hadController = !!navigator.serviceWorker.controller;
    const onChange = () => { if (hadController) location.reload(); hadController = true; };
    navigator.serviceWorker.addEventListener('controllerchange', onChange);
    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(() => {});
    return () => navigator.serviceWorker.removeEventListener('controllerchange', onChange);
  }, []);

  const ptr = usePullToRefresh();

  const f = app.zones.from;
  const pill = app.ready ? `${abbr(f, app.now)} · ${utcLabel(zoneOffsetMs(f, app.now) / 60000)}` : '—';
  const nextTheme = app.theme === 'dark' ? 'light' : 'dark';

  return (
    <>
      <div className={`ptr${ptr.state === 'ready' ? ' is-dragging is-ready' : ptr.state ? ` is-${ptr.state}` : ''}`} ref={ptr.ref} aria-hidden="true">
        <RefreshCw />
        <span>{ptr.text}</span>
      </div>

      <header className="topbar">
        <div className="mx-auto flex h-14 w-full max-w-xl items-center gap-3 px-4 md:max-w-2xl lg:h-16 lg:max-w-6xl lg:px-8">
          <Link href="/" className="flex items-center gap-2.5 no-underline" aria-label="TimeBridge home">
            <BrandMark className="h-[30px] w-[30px] shrink-0" />
            <span className="text-[1.0625rem] font-[650] tracking-tight">TimeBridge</span>
          </Link>

          <nav className="topnav ml-6 hidden lg:flex" aria-label="Sections">
            {NAV.map(({ href, label, Icon }) => (
              <Link key={href} href={href} aria-current={current(href) ? 'page' : undefined}>
                <Icon aria-hidden="true" />
                {label}
              </Link>
            ))}
          </nav>

          <div className="ml-auto flex min-w-0 items-center gap-2">
            <span className="pill" title="Current time zone of the first city">{pill}</span>
            <button type="button" className="round-btn" onClick={() => app.setTheme(nextTheme)}
              aria-label={`Use ${nextTheme} theme`} title={`Use ${nextTheme} theme`}>
              {app.theme === 'dark' ? <Moon /> : <Sun />}
            </button>
          </div>
        </div>
      </header>

      {/* Leave room below the content for the floating buttons, so they never cover the last card. */}
      <main className={`mx-auto w-full max-w-xl px-4 pt-4 md:max-w-2xl lg:max-w-6xl lg:px-8 lg:pt-8 ${
        installed ? 'pb-[calc(var(--tabbar-h)+env(safe-area-inset-bottom)+28px)] lg:pb-14'
          : onCalendar ? 'pb-[calc(var(--tabbar-h)+env(safe-area-inset-bottom)+156px)] lg:pb-24'
            : 'pb-[calc(var(--tabbar-h)+env(safe-area-inset-bottom)+92px)] lg:pb-24'}`}>
        {children}
      </main>

      <nav className="tabbar lg:hidden" aria-label="Sections">
        {NAV.map(({ href, label, Icon }) => (
          <Link key={href} href={href} aria-current={current(href) ? 'page' : undefined}>
            <Icon aria-hidden="true" strokeWidth={current(href) ? 2.3 : 1.9} />
            {label}
          </Link>
        ))}
      </nav>

      {/* Floating install button, as in the first version of the app. Hidden once installed. */}
      {!installed && (
        <button type="button" className={`install-fab${onCalendar ? ' is-raised' : ''}`} aria-haspopup="dialog"
          onClick={() => { ui.open({ name: 'install' }); track('save-guide-opened'); }}
          aria-label="Install the app" title="Install the app">
          <PhoneDownload className="lg:hidden" />
          <MonitorDown className="hidden lg:block" aria-hidden="true" />
          <span className="hidden lg:inline">Install app</span>
        </button>
      )}

      {ui.toast && (
        <div key={ui.toast.id} className={`toast${ui.toast.kind === 'error' ? ' is-error' : ''}`} role="status">
          <span className="flex-1">{ui.toast.text}</span>
          <button type="button" className="icon-btn border-0" onClick={ui.dismiss} aria-label="Dismiss"><X /></button>
        </div>
      )}

      <ZonePicker />
      <InstallSheet prompt={installPrompt} onUsedPrompt={() => setInstallPrompt(null)} />
      <EventEditor />
      <FeedEventSheet />
      <FeedForm />
      <HoursSheet />
    </>
  );
}

/* The installed app has no reload button, so a pull down from the top of
 * the page fetches the latest version (online only). */
function usePullToRefresh() {
  const ref = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'' | 'dragging' | 'ready' | 'refreshing'>('');
  const [text, setText] = useState('Pull to refresh');

  useEffect(() => {
    const READY_AT = 58;
    const damp = (dy: number) => Math.min(dy * 0.45, 90);
    const scrollTop = () => (document.scrollingElement || document.documentElement).scrollTop;
    let startY: number | null = null;
    let show = 0;
    let refreshing = false;
    const setPos = (y: number) => { if (ref.current) ref.current.style.transform = `translate(-50%, ${y - 64}px)`; };
    const retract = () => {
      setState('');
      setText('Pull to refresh');
      if (ref.current) ref.current.style.transform = '';
    };
    const onStart = (ev: TouchEvent) => {
      if (refreshing || ev.touches.length !== 1) return;
      const target = ev.target as Element;
      if (document.querySelector('dialog[open]') || target.closest('dialog, input, .tl-scroll')) return;
      if (scrollTop() > 1) return;
      startY = ev.touches[0].clientY;
      show = 0;
    };
    const onMove = (ev: TouchEvent) => {
      if (refreshing || startY === null) return;
      const dy = ev.touches[0].clientY - startY;
      if (dy <= 0 && show === 0) { startY = null; return; } // normal scroll up
      if (scrollTop() > 1) { startY = null; retract(); return; }
      ev.preventDefault();
      show = damp(Math.max(dy, 0));
      const ready = show >= READY_AT;
      setState(ready ? 'ready' : 'dragging');
      setText(ready ? 'Release to refresh' : 'Pull to refresh');
      setPos(show);
    };
    const finish = () => {
      if (refreshing || startY === null) return;
      startY = null;
      if (show < READY_AT) { retract(); return; }
      if (!navigator.onLine) {
        setState('');
        setText('You’re offline');
        setPos(72);
        setTimeout(retract, 1200);
        return;
      }
      refreshing = true;
      setState('refreshing');
      setText('Refreshing…');
      setPos(72);
      setTimeout(() => location.reload(), 350);
    };
    document.addEventListener('touchstart', onStart, { passive: true });
    document.addEventListener('touchmove', onMove, { passive: false });
    document.addEventListener('touchend', finish);
    document.addEventListener('touchcancel', finish);
    return () => {
      document.removeEventListener('touchstart', onStart);
      document.removeEventListener('touchmove', onMove);
      document.removeEventListener('touchend', finish);
      document.removeEventListener('touchcancel', finish);
    };
  }, []);

  return { ref, state, text };
}
