import { describe, expect, it } from 'vitest';
import { dayInZone } from '../../src/lib/dates';
import { completionRate, currentStreak, doneDays, habitLogId, isDue, weekdaysLabel } from '../../src/lib/habits';

const daily = { weekdays: [0, 1, 2, 3, 4, 5, 6], active: true };
const monFri = { weekdays: [1, 2, 3, 4, 5], active: true };
const set = (...d: string[]) => new Set(d);

describe('isDue', () => {
  it('follows the weekday schedule', () => {
    expect(isDue(monFri, '2026-12-21')).toBe(true);    // Monday
    expect(isDue(monFri, '2026-12-19')).toBe(false);   // Saturday
    expect(isDue(daily, '2026-12-19')).toBe(true);
  });
  it('an inactive habit is never due', () => expect(isDue({ ...daily, active: false }, '2026-12-21')).toBe(false));
});

describe('doneDays', () => {
  it('counts only ticked rows for that habit; unticked (done=false) rows do not count', () => {
    const logs = [
      { habit_id: 'h1', day: '2026-12-22', done: true }, { habit_id: 'h1', day: '2026-12-23', done: false },
      { habit_id: 'h2', day: '2026-12-22', done: true },
    ];
    expect([...doneDays(logs, 'h1')]).toEqual(['2026-12-22']);
  });
});

describe('currentStreak', () => {
  it('counts consecutive ticked days ending today', () => {
    expect(currentStreak(daily, set('2026-12-22', '2026-12-23', '2026-12-24'), '2026-12-24')).toBe(3);
  });
  it('an open (unticked) today does not break the streak', () => {
    expect(currentStreak(daily, set('2026-12-22', '2026-12-23'), '2026-12-24')).toBe(2);
  });
  it('a missed earlier day ends the streak', () => {
    expect(currentStreak(daily, set('2026-12-24', '2026-12-22'), '2026-12-24')).toBe(1);     // 23rd missed
    expect(currentStreak(daily, set('2026-12-22'), '2026-12-24')).toBe(0);                  // today open, 23rd missed
  });
  it('skips days the habit is not scheduled: a Mon–Fri habit keeps its streak over the weekend', () => {
    const done = set('2026-12-16', '2026-12-17', '2026-12-18');   // Wed, Thu, Fri
    expect(currentStreak(monFri, done, '2026-12-21')).toBe(3);                              // Monday, still open
    expect(currentStreak(monFri, set(...done, '2026-12-21'), '2026-12-21')).toBe(4);        // Monday ticked
  });
  it('ticking on a day that is not scheduled neither helps nor hurts', () => {
    expect(currentStreak(monFri, set('2026-12-18', '2026-12-19', '2026-12-17'), '2026-12-21')).toBe(2);
  });
  it('a missed scheduled day ends it even across a weekend', () => {
    expect(currentStreak(monFri, set('2026-12-18', '2026-12-16'), '2026-12-21')).toBe(1);   // Thursday missed
  });
  it('days before the habit existed are not misses', () => {
    const d = set('2026-12-23', '2026-12-24');
    expect(currentStreak(daily, d, '2026-12-24', '2026-12-23')).toBe(2);
    expect(currentStreak(daily, d, '2026-12-24')).toBe(2);   // would also stop at the first missed day
    expect(currentStreak(daily, set('2026-12-24'), '2026-12-24', '2026-12-24')).toBe(1);
  });
  it('an inactive habit has no streak', () => expect(currentStreak({ ...daily, active: false }, set('2026-12-24'), '2026-12-24')).toBe(0));
  it('the same instant gives different streaks in different timezones, because "today" differs', () => {
    const now = Date.parse('2026-12-23T23:30:00Z');
    const done = set('2026-12-21', '2026-12-22');
    expect(currentStreak(daily, done, dayInZone(now, 'Africa/Accra'))).toBe(2);       // today = 23rd, still open
    expect(currentStreak(daily, done, dayInZone(now, 'Pacific/Auckland'))).toBe(0);   // today = 24th; the 23rd was missed
  });
});

describe('completionRate', () => {
  const today = '2026-12-24';
  it('is done / due over the range; an unticked today is not yet a miss', () => {
    expect(completionRate(daily, set('2026-12-15', '2026-12-16', '2026-12-17'), '2026-12-15', today, today)).toEqual({ due: 9, done: 3, pct: 33 });
    expect(completionRate(daily, set('2026-12-15', '2026-12-16', '2026-12-17', today), '2026-12-15', today, today)).toEqual({ due: 10, done: 4, pct: 40 });
  });
  it('ignores days before the habit existed and days after today', () => {
    expect(completionRate(daily, set(), '2026-12-15', today, today, '2026-12-20')).toEqual({ due: 4, done: 0, pct: 0 });
    expect(completionRate(daily, set(), '2026-12-22', '2026-12-31', today)).toEqual({ due: 2, done: 0, pct: 0 });
  });
  it('is null (not 0%) when nothing was due', () => {
    expect(completionRate({ weekdays: [0], active: true }, set(), '2026-12-21', '2026-12-25', today).pct).toBeNull();
  });
});

describe('habitLogId', () => {
  const H = '11111111-1111-4111-8111-111111111111';
  it('is deterministic, so two devices produce the same id for the same habit and day', async () => {
    expect(await habitLogId(H, '2026-12-24')).toBe(await habitLogId(H, '2026-12-24'));
  });
  it('differs by habit and by day', async () => {
    const ids = new Set([await habitLogId(H, '2026-12-24'), await habitLogId(H, '2026-12-25'), await habitLogId('22222222-2222-4222-8222-222222222222', '2026-12-24')]);
    expect(ids.size).toBe(3);
  });
  it('is a well-formed UUID (version 8, RFC variant) the database will accept', async () => {
    expect(await habitLogId(H, '2026-12-24')).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
  it('never changes: ids are stored in the database, so this value is pinned', async () => {
    // Pinned from the current implementation (a change-detector, not an independent reference value).
    expect(await habitLogId(H, '2026-12-24')).toBe('f0fcf946-013d-84b7-bcac-23053b768bf7');
  });
});

describe('weekdaysLabel', () => {
  it('names common schedules', () => {
    expect(weekdaysLabel([0, 1, 2, 3, 4, 5, 6])).toBe('Every day');
    expect(weekdaysLabel([5, 4, 3, 2, 1])).toBe('Weekdays');
    expect(weekdaysLabel([6, 0])).toBe('Weekends');
    expect(weekdaysLabel([1, 3, 5])).toBe('Mon, Wed, Fri');
  });
});
