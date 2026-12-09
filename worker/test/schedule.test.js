import { test } from 'node:test';
import assert from 'node:assert/strict';
import { occurrences, nextReminder, nextGapChange, TZ } from '../src/schedule.js';

const iso = (ms) => new Date(ms).toISOString();
const lagos = (ms) => TZ.formatTime('Africa/Lagos', new Date(ms));

test('weekday 9:00 AM Denver standup survives the March DST switch', () => {
  const ev = { start_local: '2026-03-02T09:00', tz: 'America/Denver', repeat: 'weekdays' };
  const occ = occurrences(ev, Date.parse('2026-03-05T00:00Z'), Date.parse('2026-03-12T00:00Z'));
  // Thu 5, Fri 6, (weekend skipped), Mon 9, Tue 10, Wed 11
  assert.deepEqual(occ.map(iso), [
    '2026-03-05T16:00:00.000Z', '2026-03-06T16:00:00.000Z', // MST: 5:00 PM Lagos
    '2026-03-09T15:00:00.000Z', '2026-03-10T15:00:00.000Z', '2026-03-11T15:00:00.000Z', // MDT: 4:00 PM Lagos
  ]);
  assert.equal(lagos(occ[0]), '5:00 PM');
  assert.equal(lagos(occ[2]), '4:00 PM');
});

test('weekly repeats on the start weekday only; none repeats once', () => {
  const weekly = { start_local: '2026-12-09T10:30', tz: 'America/Denver', repeat: 'weekly' };
  const occ = occurrences(weekly, Date.parse('2026-12-01Z'), Date.parse('2027-01-01Z'));
  assert.deepEqual(occ.map((ms) => new Date(ms).getUTCDate()), [9, 16, 23, 30]);
  const once = { start_local: '2026-12-09T10:30', tz: 'America/Denver', repeat: 'none' };
  assert.equal(occurrences(once, Date.parse('2026-12-01Z'), Date.parse('2027-01-01Z')).length, 1);
  assert.equal(occurrences(once, Date.parse('2026-12-10Z'), Date.parse('2027-01-01Z')).length, 0);
});

test('nextReminder fires remind_min before the next occurrence, then advances', () => {
  const ev = { start_local: '2026-12-07T09:00', tz: 'America/Denver', repeat: 'daily', remind_min: 15 };
  const now = Date.parse('2026-12-09T16:30Z'); // 9:30 AM MST — today's already past
  const r = nextReminder(ev, now);
  assert.equal(iso(r.startAt), '2026-12-10T16:00:00.000Z');
  assert.equal(iso(r.fireAt), '2026-12-10T15:45:00.000Z');
  const r2 = nextReminder(ev, r.fireAt); // after sending, it rolls to the next day
  assert.equal(iso(r2.startAt), '2026-12-11T16:00:00.000Z');
  assert.deepEqual(nextReminder({ ...ev, remind_min: null }, now), { fireAt: null, startAt: null });
  const past = { start_local: '2026-01-01T09:00', tz: 'UTC', repeat: 'none', remind_min: 5 };
  assert.equal(nextReminder(past, now).fireAt, null);
});

test('finds the US spring-forward switch from Lagos’s point of view', () => {
  const c = nextGapChange('America/Denver', 'Africa/Lagos', Date.parse('2026-03-05T12:00Z'));
  assert.equal(iso(c.at), '2026-03-08T09:00:00.000Z'); // 2:00 AM MST
  assert.equal(c.beforeMin, 480);
  assert.equal(c.afterMin, 420);
  assert.equal(c.zone, 'America/Denver');
  assert.equal(nextGapChange('America/Denver', 'Africa/Lagos', Date.parse('2026-12-09T12:00Z')), null);
  const fall = nextGapChange('America/Denver', 'Africa/Lagos', Date.parse('2026-10-30T12:00Z'));
  assert.equal(iso(fall.at), '2026-11-01T08:00:00.000Z');
  assert.equal(fall.afterMin, 480);
});
