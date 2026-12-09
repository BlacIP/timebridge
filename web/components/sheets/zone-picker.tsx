'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { MapPin, Search, X } from 'lucide-react';
import { useApp } from '../app-state';
import { useUI } from '../ui-state';
import { allZones, popularZones, searchZones, deviceZone, city, abbr, type ZoneEntry } from '@/lib/zones';
import { formatTime } from '@/lib/tz';

export function ZonePicker() {
  const app = useApp();
  const ui = useUI();
  const sheet = ui.sheet?.name === 'picker' ? ui.sheet : null;
  const ref = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (sheet && !d.open) {
      setQuery('');
      setDebounced('');
      d.showModal();
      input.current?.focus();
    }
    if (!sheet && d.open) d.close();
  }, [sheet]);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query), 120);
    return () => clearTimeout(t);
  }, [query]);

  const selected = sheet ? app.zones[sheet.slot] : null;
  const sections = useMemo((): [string, ZoneEntry[]][] => {
    if (!sheet) return [];
    const results = searchZones(debounced);
    return results
      ? [[results.length ? 'Results' : 'No matches. Try a city or zone name', results.slice(0, 80)]]
      : [['Popular', popularZones()], ['All time zones', allZones()]];
  }, [sheet, debounced]);

  const now = new Date();
  const dz = sheet && !debounced.trim() ? deviceZone() : null;

  const choose = (id: string) => {
    if (sheet) app.setZone(sheet.slot, id);
    ui.close();
  };

  return (
    <dialog ref={ref} className="sheet" aria-label="Choose a time zone" onClose={ui.close}
      onClick={(e) => { if (e.target === ref.current) ui.close(); }}>
      <div className="sheet-panel">
        <div className="flex gap-2 p-3.5 pb-3">
          <label className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-ink-3" aria-hidden="true" />
            <input ref={input} type="search" className="input pl-10" value={query} onChange={(e) => setQuery(e.target.value)}
              placeholder="City or zone: MST, Lagos, London…" aria-label="Search time zones"
              autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} />
          </label>
          <button type="button" className="round-btn h-12 w-12 rounded-xl" onClick={ui.close} aria-label="Close"><X /></button>
        </div>
        <div className="overflow-y-auto overscroll-contain border-t border-line px-2 pb-[calc(12px+env(safe-area-inset-bottom))] pt-1">
          {sheet && dz && (
            <>
              <p className="eyebrow px-3 pb-1.5 pt-3.5">My location</p>
              <ZoneRow id={dz} title={<><MapPin className="mr-1.5 inline h-3.5 w-3.5 -translate-y-px text-from" aria-hidden="true" />{city(dz)}, where I am</>}
                sub={`Detected from this device · ${dz}`} now={now} selected={dz === selected} onPick={choose} highlight />
            </>
          )}
          {sections.map(([title, list]) => (
            <div key={title}>
              <p className="eyebrow px-3 pb-1.5 pt-3.5">{title}</p>
              {list.map((e) => (
                <ZoneRow key={`${title}:${e.id}`} id={e.id} title={e.city} sub={`${e.region ? `${e.region} · ` : ''}${e.id}`}
                  now={now} selected={e.id === selected} onPick={choose} />
              ))}
            </div>
          ))}
        </div>
      </div>
    </dialog>
  );
}

function ZoneRow({ id, title, sub, now, selected, onPick, highlight }: {
  id: string; title: React.ReactNode; sub: string; now: Date; selected: boolean; onPick(id: string): void; highlight?: boolean;
}) {
  return (
    <button type="button" className={`zone-option${selected ? ' is-selected' : ''}${highlight && !selected ? ' bg-surface-2' : ''}`}
      onClick={() => onPick(id)}>
      <span className="flex min-w-0 flex-col">
        <span className="zo-city text-[0.9375rem] font-semibold">{title}</span>
        <span className="truncate text-xs text-ink-3">{sub}</span>
      </span>
      <span className="flex shrink-0 flex-col items-end">
        <span className="tnum text-[0.9375rem]">{formatTime(id, now)}</span>
        <span className="text-[0.6875rem] text-ink-3">{abbr(id, now)}</span>
      </span>
    </button>
  );
}
