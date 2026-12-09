'use client';
import { useEffect } from 'react';
import { Plus } from 'lucide-react';
import { useUI } from '../ui-state';
import { useCalendar } from '../calendar-state';
import { MonthCard } from './month';
import { AgendaCard } from './agenda';

export function CalendarView() {
  const ui = useUI();
  const cal = useCalendar();
  useEffect(() => { cal.start(); }, [cal]);

  return (
    <>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start lg:gap-6">
        <MonthCard />
        <div className="lg:sticky lg:top-24">
          <AgendaCard />
        </div>
      </div>
      <button type="button" className="fab lg:hidden" onClick={() => ui.open({ name: 'event' })}>
        <Plus aria-hidden="true" />New
      </button>
    </>
  );
}
