/* localStorage that never throws (private mode, full storage, server render).
 * The keys are the same ones the earlier version of the app used, so people
 * keep their zones, working hours and sync code. */

export const KEYS = {
  zones: 'timebridge-zones',
  theme: 'timebridge-theme',
  hours: 'timebridge-hours',
  calSlot: 'timebridge-cal-zone',
  calCache: 'timebridge-cal-cache',
  used: 'timebridge-cal-used',
} as const;

export const store = {
  get(key: string): string | null {
    try { return localStorage.getItem(key); } catch { return null; }
  },
  set(key: string, value: string) {
    try { localStorage.setItem(key, value); } catch { /* private mode or full */ }
  },
  json<T>(key: string): T | null {
    try { return JSON.parse(localStorage.getItem(key) || 'null') as T; } catch { return null; }
  },
};

/** Counts a custom event in GoatCounter; a no-op if analytics is blocked or offline. */
export function track(name: string) {
  try {
    const gc = (window as unknown as { goatcounter?: { count(o: object): void } }).goatcounter;
    gc?.count({ path: name, event: true });
  } catch { /* analytics must never break the app */ }
}

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
}
