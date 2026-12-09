/* TimeBridge API client and Web Push subscription.
 * No sign-up: this device makes a random 256-bit token (its "sync code")
 * on first use. Entering the same code on another device shares the calendar. */
import { store } from './storage';

const TOKEN_KEY = 'timebridge-token';
// Empty: the API is on the app's own address (the Node server serves both).
const configured = (process.env.NEXT_PUBLIC_API_BASE || '').replace(/\/+$/, '');
const base = () => configured || (typeof location !== 'undefined' ? location.origin : '');

const b64u = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function b64uToBytes(s: string) {
  const t = s.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(t + '='.repeat((4 - (t.length % 4)) % 4)), (c) => c.charCodeAt(0));
}

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

export function token() {
  let t = store.get(TOKEN_KEY);
  if (!t || !TOKEN_RE.test(t)) {
    t = b64u(crypto.getRandomValues(new Uint8Array(32)));
    store.set(TOKEN_KEY, t);
  }
  return t;
}

export function setToken(code: string) {
  const t = String(code || '').trim();
  if (!TOKEN_RE.test(t)) throw new Error('That sync code doesn’t look right. It’s 43 letters and numbers.');
  store.set(TOKEN_KEY, t);
}

export async function request<T = Record<string, unknown>>(path: string, { method = 'GET', body }: { method?: string; body?: unknown } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(base() + path, {
      method,
      headers: { Authorization: `Bearer ${token()}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error(navigator.onLine ? 'Couldn’t reach the calendar server.' : 'You’re offline.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Server error (${res.status}).`);
  return data as T;
}

/* ---------- Device ---------- */

export const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isStandalone = () => matchMedia('(display-mode: standalone)').matches
  || (navigator as unknown as { standalone?: boolean }).standalone === true;
/** iPhone, iPad and Mac open .ics links straight into Apple Calendar. */
export const isApple = () => isIOS() || /Macintosh/.test(navigator.userAgent);

/* ---------- Push ---------- */

export type PushState = 'needs-install' | 'unsupported' | 'denied' | 'on' | 'off' | 'no-worker';

// navigator.serviceWorker.ready never settles without a registered worker (e.g. `next dev`).
async function registration() {
  const ready = navigator.serviceWorker.ready;
  const timeout = new Promise<null>((r) => setTimeout(() => r(null), 4000));
  return Promise.race([ready, timeout]);
}

export async function pushState(): Promise<PushState> {
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  if (!supported) return isIOS() && !isStandalone() ? 'needs-install' : 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await registration();
  if (!reg) return 'no-worker';
  const sub = await reg.pushManager.getSubscription();
  return sub && Notification.permission === 'granted' ? 'on' : 'off';
}

let vapidKey: string | null = null;
async function loadVapidKey() {
  if (vapidKey) return vapidKey;
  const res = await fetch(`${base()}/api/vapid`);
  vapidKey = (await res.json()).publicKey;
  if (!vapidKey) throw new Error('Notifications aren’t configured on the server.');
  return vapidKey;
}

const deviceName = () => (isIOS() ? 'iPhone/iPad' : /Android/i.test(navigator.userAgent) ? 'Android'
  : /Mac/.test(navigator.platform) ? 'Mac' : /Win/.test(navigator.platform) ? 'Windows' : 'Browser');

async function saveSubscription(sub: PushSubscription) {
  await request('/api/subscriptions', { method: 'POST', body: { subscription: sub.toJSON(), device: deviceName() } });
}

/** Must run inside a click handler: iOS only shows the permission prompt for a direct tap. */
export async function enablePush() {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error(permission === 'denied'
      ? 'Notifications are blocked. Allow them for TimeBridge in your device settings.'
      : 'Notifications weren’t allowed.');
  }
  const key = await loadVapidKey();
  const reg = await registration();
  if (!reg) throw new Error('Reload the app and try again.');
  let sub = await reg.pushManager.getSubscription();
  const current = sub?.options?.applicationServerKey;
  if (sub && current && b64u(new Uint8Array(current)) !== key) {
    await sub.unsubscribe(); // server keys changed: start over
    sub = null;
  }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uToBytes(key) });
  await saveSubscription(sub);
}

export async function disablePush() {
  const reg = await registration();
  const sub = reg && (await reg.pushManager.getSubscription());
  if (!sub) return;
  await request('/api/subscriptions', { method: 'DELETE', body: { endpoint: sub.endpoint } }).catch(() => {});
  await sub.unsubscribe();
}

/** Browsers occasionally rotate subscriptions; re-sending on each launch keeps the server current. */
export async function refreshSubscription() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const reg = await registration();
  const sub = reg && (await reg.pushManager.getSubscription());
  if (sub) await saveSubscription(sub).catch(() => {});
}

/* ---------- Calendar files ---------- */

export type IcsEvent = {
  title: string; start_local: string; tz: string; repeat?: string;
  remind_min?: number | null; duration_min?: number; details?: string;
};

export const icsUrl = (ev: IcsEvent) => `${base()}/ics?${new URLSearchParams({
  title: ev.title, start: ev.start_local, tz: ev.tz, repeat: ev.repeat || 'none',
  remind: ev.remind_min == null ? '' : String(ev.remind_min), dur: String(ev.duration_min || 30),
  ...(ev.details ? { details: ev.details } : {}),
})}`;

export const calendarFeedUrl = (t: string) => `${base()}/cal/${t}.ics`;
