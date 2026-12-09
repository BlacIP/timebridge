import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFeed, normalizeFeedUrl } from '../src/feeds.js';

// Shaped like Google Calendar's secret iCal export.
const ICS = `BEGIN:VCALENDAR
PRODID:-//Google Inc//Google Calendar 70.9054//EN
VERSION:2.0
CALSCALE:GREGORIAN
X-WR-CALNAME:Work
X-WR-TIMEZONE:America/Denver
BEGIN:VTIMEZONE
TZID:America/Denver
BEGIN:DAYLIGHT
TZOFFSETFROM:-0700
TZOFFSETTO:-0600
TZNAME:MDT
DTSTART:19700308T020000
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU
END:DAYLIGHT
BEGIN:STANDARD
TZOFFSETFROM:-0600
TZOFFSETTO:-0700
TZNAME:MST
DTSTART:19701101T020000
RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU
END:STANDARD
END:VTIMEZONE
BEGIN:VEVENT
DTSTART;TZID=America/Denver:20260302T090000
DTEND;TZID=America/Denver:20260302T091500
RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR
EXDATE;TZID=America/Denver:20260306T090000
DTSTAMP:20260101T000000Z
UID:standup@google.com
SUMMARY:Daily standup
STATUS:CONFIRMED
END:VEVENT
BEGIN:VEVENT
DTSTART;TZID=America/Denver:20260310T110000
DTEND;TZID=America/Denver:20260310T111500
RECURRENCE-ID;TZID=America/Denver:20260310T090000
DTSTAMP:20260101T000000Z
UID:standup@google.com
SUMMARY:Daily standup (moved)
END:VEVENT
BEGIN:VEVENT
DTSTART:20260309T200000Z
DTEND:20260309T210000Z
DTSTAMP:20260101T000000Z
UID:review@google.com
SUMMARY:Design review
END:VEVENT
BEGIN:VEVENT
DTSTART:20260311T200000Z
DTEND:20260311T210000Z
DTSTAMP:20260101T000000Z
UID:cancelled@google.com
SUMMARY:Cancelled sync
STATUS:CANCELLED
END:VEVENT
BEGIN:VEVENT
DTSTART;VALUE=DATE:20260309
DTEND;VALUE=DATE:20260310
DTSTAMP:20260101T000000Z
UID:allday@google.com
SUMMARY:Company holiday
END:VEVENT
END:VCALENDAR`.replace(/\n/g, '\r\n');

test('expands a Google-style feed: recurrence, EXDATE, moved instance, cancellations, all-day', () => {
  const occ = parseFeed(ICS, Date.parse('2026-03-05T00:00Z'), Date.parse('2026-03-12T00:00Z'));
  const rows = occ.map((o) => `${new Date(o.start_ms).toISOString()} ${o.title} ${o.tz} ${o.start_local} ${o.duration_min}`);
  assert.deepEqual(rows, [
    '2026-03-05T16:00:00.000Z Daily standup America/Denver 2026-03-05T09:00 15',
    // Mar 6 removed by EXDATE
    '2026-03-09T15:00:00.000Z Daily standup America/Denver 2026-03-09T09:00 15', // now MDT
    '2026-03-09T20:00:00.000Z Design review UTC 2026-03-09T20:00 60',
    '2026-03-10T17:00:00.000Z Daily standup (moved) America/Denver 2026-03-10T11:00 15',
    '2026-03-11T15:00:00.000Z Daily standup America/Denver 2026-03-11T09:00 15',
  ]);
});

test('accepts webcal:// and https:// links only', () => {
  assert.equal(normalizeFeedUrl(' webcal://calendar.google.com/x/basic.ics '), 'https://calendar.google.com/x/basic.ics');
  assert.throws(() => normalizeFeedUrl('http://example.com/a.ics'));
  assert.throws(() => normalizeFeedUrl('not a url'));
});

test('“Add to calendar” .ics: repeating events keep their zone, alarms included', async () => {
  const { icsResponse } = await import('../src/ics-export.js');
  const res = icsResponse(new URL('https://x/ics?title=Standup%2C%20team&start=2026-12-10T09:00&tz=America/Denver&repeat=weekdays&remind=15&dur=15'));
  assert.equal(res.headers.get('content-type'), 'text/calendar; charset=utf-8');
  const text = await res.text();
  assert.match(text, /DTSTART;TZID=America\/Denver:20261210T090000\r\n/);
  assert.match(text, /DTEND;TZID=America\/Denver:20261210T091500\r\n/);
  assert.match(text, /RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR\r\n/);
  assert.match(text, /SUMMARY:Standup\\, team\r\n/);
  assert.match(text, /TRIGGER:-PT15M\r\n/);
  assert.match(text, /DESCRIPTION:Added from TimeBridge\r\n/);
  const once = await icsResponse(new URL('https://x/ics?title=Call&start=2026-12-10T09:00&tz=America/Denver&details=9%3A00%20AM%20MST%20%3D%205%3A00%20PM%20WAT')).text();
  assert.match(once, /DTSTART:20261210T160000Z\r\n/);
  assert.match(once, /DESCRIPTION:9:00 AM MST = 5:00 PM WAT\\n\\nAdded from TimeBridge\r\n/);
  assert.equal(icsResponse(new URL('https://x/ics?start=bad&tz=America/Denver')).status, 400);
});

test('Calendar subscription feed: every event, zone rules, next time in both zones', async () => {
  const { calendarFeed, vtimezone } = await import('../src/ics-export.js');
  const now = Date.UTC(2026, 11, 9, 12);
  const events = [
    { id: 'a1', title: 'Standup', start_local: '2026-12-01T09:00', tz: 'America/Denver', repeat: 'weekdays', remind_min: 15, duration_min: 15 },
    { id: 'b2', title: 'Review', start_local: '2026-12-20T17:00', tz: 'Africa/Lagos', repeat: 'none', remind_min: null, duration_min: 60 },
  ];
  const res = calendarFeed(events, (ms) => new Date(ms).toISOString(), now);
  assert.equal(res.headers.get('content-type'), 'text/calendar; charset=utf-8');
  const text = (await res.text()).replace(/\r\n /g, ''); // unfold
  assert.match(text, /X-WR-CALNAME:TimeBridge\r\n/);
  assert.match(text, /UID:a1@timebridge\r\n/);
  assert.match(text, /UID:b2@timebridge\r\n/);
  assert.match(text, /DTSTART;TZID=America\/Denver:20261201T090000\r\n/);
  assert.match(text, /DTSTART:20261220T160000Z\r\n/);
  // Next weekday occurrence after Dec 9 12:00Z is Dec 9 09:00 MST = 16:00Z.
  assert.match(text, /DESCRIPTION:Next: 2026-12-09T16:00:00.000Z\\nSet in America\/Denver time./);
  assert.equal((text.match(/BEGIN:VTIMEZONE/g) || []).length, 1); // only repeating events' zones
  assert.match(text, /RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU\r\nTZOFFSETFROM:-0700\r\nTZOFFSETTO:-0600/);
  assert.match(text, /RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU\r\nTZOFFSETFROM:-0600\r\nTZOFFSETTO:-0700/);
  // EU "last Sunday" rules; Lagos has no clock changes.
  assert.ok(vtimezone('Europe/London', now).includes('RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU'));
  assert.ok(vtimezone('Africa/Lagos', now).includes('TZOFFSETTO:+0100'));
});
