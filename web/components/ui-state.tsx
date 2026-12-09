'use client';
/* Which sheet is open, and short messages ("toasts"). Sheets are opened
 * from several pages, so they are mounted once, in the app shell. */
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Wall } from '@/lib/tz';
import type { CalItem } from './calendar-state';

export type Sheet =
  | { name: 'picker'; slot: 'from' | 'to' }
  | { name: 'install' }
  | { name: 'event'; event?: CalItem | null; preset?: { wall: Wall; tz: string } }
  | { name: 'feed-event'; item: CalItem }
  | { name: 'feed' }
  | { name: 'hours' };

export type Toast = { id: number; text: string; kind: 'info' | 'error' };

type UIState = {
  sheet: Sheet | null;
  open(s: Sheet): void;
  close(): void;
  toast: Toast | null;
  notify(text: string, kind?: Toast['kind']): void;
  dismiss(): void;
};

const Ctx = createContext<UIState | null>(null);

export function useUI() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useUI outside UIProvider');
  return v;
}

export function UIProvider({ children }: { children: ReactNode }) {
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const open = useCallback((s: Sheet) => setSheet(s), []);
  const close = useCallback(() => setSheet(null), []);
  const dismiss = useCallback(() => { clearTimeout(timer.current); setToast(null); }, []);
  const notify = useCallback((text: string, kind: Toast['kind'] = 'info') => {
    clearTimeout(timer.current);
    setToast({ id: Date.now(), text, kind });
    timer.current = setTimeout(() => setToast(null), kind === 'error' ? 8000 : 5000);
  }, []);

  const value = useMemo(() => ({ sheet, open, close, toast, notify, dismiss }), [sheet, open, close, toast, notify, dismiss]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
