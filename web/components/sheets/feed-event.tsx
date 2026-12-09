'use client';
import { Sheet } from '../sheet';
import { useUI } from '../ui-state';
import { useCalendar, remindText } from '../calendar-state';
import { city, abbr } from '@/lib/zones';
import { formatTime, formatDate } from '@/lib/tz';

/** Read-only details for an event that comes from a subscribed calendar. */
export function FeedEventSheet() {
  const ui = useUI();
  const cal = useCalendar();
  const item = ui.sheet?.name === 'feed-event' ? ui.sheet.item : null;
  const at = item ? new Date(item.at) : null;
  const zones = [...new Set([cal.calZone, cal.otherZone])];

  return (
    <Sheet open={!!item} title={item?.title || 'Event'} onClose={ui.close}>
      {item && at && (
        <>
          <div className="grid grid-cols-2 gap-2.5">
            {zones.map((z, i) => (
              <div key={z} className="flex flex-col rounded-2xl bg-surface-2 p-3.5">
                <span className="flex items-center gap-2 text-xs font-semibold muted">
                  <span className={`dot ${i === 0 ? 'dot-to' : 'dot-from'} h-2 w-2`} />{city(z)}
                </span>
                <span className="tnum mt-1 text-[1.375rem] font-normal">
                  {formatTime(z, at)} <small className="text-xs faint">{abbr(z, at)}</small>
                </span>
                <span className="text-[0.8125rem] muted">{formatDate(z, at)}</span>
              </div>
            ))}
          </div>
          <p className="text-[0.8125rem] faint">
            From your “{item.feed_name || 'Calendar'}” calendar · {remindText(item.remind_min)}. Edit the meeting in Google
            Calendar; change the reminder in Settings, under Subscribed calendars.
          </p>
        </>
      )}
    </Sheet>
  );
}
