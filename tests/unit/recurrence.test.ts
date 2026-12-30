import { describe, expect, it } from 'vitest';
import { daysBetween, zonedToUtc } from '../../src/lib/dates';
import { expandAll, expandEvent, type EventLike } from '../../src/lib/recurrence';

const t = (s: string) => Date.parse(s);
const iso = (ms: number) => new Date(ms).toISOString();
const ev = (o: Partial<EventLike> & { starts_at: string; ends_at: string }): EventLike => ({
  id: 'e1', timezone: 'Africa/Accra', all_day: false, recurrence: null, recurrence_until: null, ...o,
});
const starts = (occ: { start: number }[]) => occ.map(o => iso(o.start));

describe('single events', () => {
  const e = ev({ starts_at: '2026-11-06T09:00:00Z', ends_at: '2026-11-06T11:00:00Z' });
  it('is returned only when it intersects the range', () => {
    expect(expandEvent(e, t('2026-11-06T00:00:00Z'), t('2026-11-07T00:00:00Z'))).toHaveLength(1);
    expect(expandEvent(e, t('2026-11-07T00:00:00Z'), t('2026-11-08T00:00:00Z'))).toHaveLength(0);
  });
  it('half-open edges: ending exactly at the range start, or starting exactly at the range end, is outside', () => {
    expect(expandEvent(e, t('2026-11-06T11:00:00Z'), t('2026-11-07T00:00:00Z'))).toHaveLength(0);
    expect(expandEvent(e, t('2026-11-05T00:00:00Z'), t('2026-11-06T09:00:00Z'))).toHaveLength(0);
    expect(expandEvent(e, t('2026-11-06T10:59:59Z'), t('2026-11-07T00:00:00Z'))).toHaveLength(1);
  });
  it('a zero-length event (a reminder) counts when its instant is in range', () => {
    const r = ev({ starts_at: '2026-11-06T09:00:00Z', ends_at: '2026-11-06T09:00:00Z' });
    expect(expandEvent(r, t('2026-11-06T09:00:00Z'), t('2026-11-06T10:00:00Z'))).toHaveLength(1);
    expect(expandEvent(r, t('2026-11-06T09:00:01Z'), t('2026-11-06T10:00:00Z'))).toHaveLength(0);
  });
  it('carries the all-day flag and event id', () => {
    const [o] = expandEvent({ ...e, all_day: true }, 0, Date.parse('2030-01-01'));
    expect(o).toMatchObject({ eventId: 'e1', allDay: true, index: 0 });
  });
  it('bad data never throws: invalid dates give nothing, an unknown timezone falls back to UTC', () => {
    expect(expandEvent(ev({ starts_at: 'nope', ends_at: 'nope' }), 0, 1e15)).toEqual([]);
    expect(expandEvent(ev({ starts_at: '2026-11-06T11:00:00Z', ends_at: '2026-11-06T09:00:00Z' }), 0, 1e15)).toEqual([]);
    const r = ev({ starts_at: '2026-11-06T09:00:00Z', ends_at: '2026-11-06T10:00:00Z', timezone: 'Mars/Base', recurrence: 'daily', recurrence_until: '2026-11-08' });
    expect(expandEvent(r, 0, 1e15)).toHaveLength(3);
  });
});

describe('repeats', () => {
  const nov = [t('2026-11-01T00:00:00Z'), t('2026-12-01T00:00:00Z')] as const;
  it('daily, with an inclusive until-date', () => {
    const e = ev({ starts_at: '2026-11-02T09:00:00Z', ends_at: '2026-11-02T10:00:00Z', recurrence: 'daily', recurrence_until: '2026-11-05' });
    expect(starts(expandEvent(e, ...nov))).toEqual(['2026-11-02T09:00:00.000Z', '2026-11-03T09:00:00.000Z', '2026-11-04T09:00:00.000Z', '2026-11-05T09:00:00.000Z']);
  });
  it('weekly, forever', () => {
    const e = ev({ starts_at: '2026-11-06T09:00:00Z', ends_at: '2026-11-06T10:00:00Z', recurrence: 'weekly' });
    expect(starts(expandEvent(e, ...nov)).map(s => s.slice(0, 10))).toEqual(['2026-11-06', '2026-11-13', '2026-11-20', '2026-11-27']);
  });
  it('monthly keeps the day-of-month and uses the last day of shorter months (Jan 31 → Feb 28 → Mar 31)', () => {
    const e = ev({ starts_at: '2026-01-31T09:00:00Z', ends_at: '2026-01-31T10:00:00Z', recurrence: 'monthly' });
    expect(starts(expandEvent(e, t('2026-01-01T00:00:00Z'), t('2026-06-01T00:00:00Z'))).map(s => s.slice(0, 10)))
      .toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31']);
  });
  it('monthly in a leap year reaches Feb 29', () => {
    const e = ev({ starts_at: '2028-01-31T09:00:00Z', ends_at: '2028-01-31T10:00:00Z', recurrence: 'monthly' });
    expect(starts(expandEvent(e, t('2028-02-01T00:00:00Z'), t('2028-03-01T00:00:00Z'))).map(s => s.slice(0, 10))).toEqual(['2028-02-29']);
  });
  it('the until-date is inclusive', () => {
    const base = { starts_at: '2026-01-31T09:00:00Z', ends_at: '2026-01-31T10:00:00Z', recurrence: 'monthly' as const };
    const r = [t('2026-03-01T00:00:00Z'), t('2026-04-01T00:00:00Z')] as const;
    expect(expandEvent(ev({ ...base, recurrence_until: '2026-03-31' }), ...r)).toHaveLength(1);
    expect(expandEvent(ev({ ...base, recurrence_until: '2026-03-30' }), ...r)).toHaveLength(0);
  });
  it('jumps straight to the range for old events and still reports the true repeat number', () => {
    const e = ev({ starts_at: '2020-01-01T09:00:00Z', ends_at: '2020-01-01T10:00:00Z', recurrence: 'daily' });
    const occ = expandEvent(e, t('2026-12-24T00:00:00Z'), t('2026-12-25T00:00:00Z'));
    expect(occ).toHaveLength(1);
    expect(occ[0].index).toBe(daysBetween('2020-01-01', '2026-12-24'));
    const w = ev({ starts_at: '2020-01-06T09:00:00Z', ends_at: '2020-01-06T10:00:00Z', recurrence: 'weekly' });
    expect(starts(expandEvent(w, t('2026-12-01T00:00:00Z'), t('2027-01-01T00:00:00Z'))).map(s => s.slice(0, 10))).toEqual(['2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28']);
    const m = ev({ starts_at: '2020-01-15T09:00:00Z', ends_at: '2020-01-15T10:00:00Z', recurrence: 'monthly' });
    expect(starts(expandEvent(m, t('2026-12-01T00:00:00Z'), t('2027-01-01T00:00:00Z'))).map(s => s.slice(0, 10))).toEqual(['2026-12-15']);
  });
  it('a multi-day event that began before the range still shows when it reaches into it', () => {
    // Mon 09:00 for 3 days, weekly. Range starts Wednesday of that week.
    const e = ev({ starts_at: '2026-12-14T09:00:00Z', ends_at: '2026-12-17T09:00:00Z', recurrence: 'weekly' });
    expect(starts(expandEvent(e, t('2026-12-16T00:00:00Z'), t('2026-12-17T00:00:00Z')))).toEqual(['2026-12-14T09:00:00.000Z']);
  });
  it('stops at the limit instead of running forever', () => {
    const e = ev({ starts_at: '2026-01-01T09:00:00Z', ends_at: '2026-01-01T10:00:00Z', recurrence: 'daily' });
    expect(expandEvent(e, t('2026-01-01T00:00:00Z'), t('2040-01-01T00:00:00Z'), 100)).toHaveLength(100);
  });
});

describe('daylight saving', () => {
  const ny = { timezone: 'America/New_York', recurrence: 'weekly' as const };
  it('a 09:00 class stays at 09:00 local when clocks go back, so its UTC time shifts', () => {
    const e = ev({ ...ny, starts_at: '2026-10-25T13:00:00Z', ends_at: '2026-10-25T14:00:00Z' });   // 09:00 EDT
    expect(starts(expandEvent(e, t('2026-10-24T00:00:00Z'), t('2026-11-10T00:00:00Z')))).toEqual(
      ['2026-10-25T13:00:00.000Z', '2026-11-01T14:00:00.000Z', '2026-11-08T14:00:00.000Z']);       // 09:00 EST from Nov 1
    expect(expandEvent(e, t('2026-10-24T00:00:00Z'), t('2026-11-10T00:00:00Z')).every(o => o.end - o.start === 3_600_000)).toBe(true);
  });
  it('an event at a time that does not exist on the spring-forward day moves to just after the gap', () => {
    const e = ev({ timezone: 'America/New_York', recurrence: 'daily', starts_at: '2026-03-07T07:30:00Z', ends_at: '2026-03-07T08:30:00Z' });   // 02:30 EST
    expect(starts(expandEvent(e, t('2026-03-07T00:00:00Z'), t('2026-03-10T00:00:00Z')))).toEqual(
      ['2026-03-07T07:30:00.000Z', '2026-03-08T07:30:00.000Z', '2026-03-09T06:30:00.000Z']);   // 03:30 EDT on the 8th, 02:30 EDT on the 9th
  });
  it('a zone without daylight saving never shifts', () => {
    const e = ev({ recurrence: 'weekly', starts_at: '2026-01-02T09:00:00Z', ends_at: '2026-01-02T10:00:00Z' });
    expect(expandEvent(e, t('2026-01-01T00:00:00Z'), t('2027-01-01T00:00:00Z')).every(o => new Date(o.start).getUTCHours() === 9)).toBe(true);
  });
  it('the same wall time is used when converting by hand', () => {
    expect(iso(zonedToUtc('2026-11-01', 9, 0, 'America/New_York'))).toBe('2026-11-01T14:00:00.000Z');
  });
});

describe('expandAll', () => {
  it('merges events in start order', () => {
    const a = ev({ id: 'a', starts_at: '2026-11-06T12:00:00Z', ends_at: '2026-11-06T13:00:00Z' });
    const b = ev({ id: 'b', starts_at: '2026-11-06T08:00:00Z', ends_at: '2026-11-06T09:00:00Z', recurrence: 'daily', recurrence_until: '2026-11-07' });
    expect(expandAll([a, b], t('2026-11-06T00:00:00Z'), t('2026-11-08T00:00:00Z')).map(o => `${o.eventId}@${iso(o.start).slice(5, 13)}`))
      .toEqual(['b@11-06T08', 'a@11-06T12', 'b@11-07T08']);
  });
});
