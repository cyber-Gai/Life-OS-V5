import { describe, expect, it } from 'vitest';
import { addDays, dayBounds, dayInZone, daysBetween, isDay, isValidTimezone, localParts, weekdayOf, zonedToUtc } from '../../src/lib/dates';

const iso = (ms: number) => new Date(ms).toISOString();

describe('calendar dates', () => {
  it('validates real dates only', () => {
    for (const ok of ['2026-12-24', '2024-02-29', '2000-01-01']) expect(isDay(ok)).toBe(true);
    for (const bad of ['2026-02-30', '2025-02-29', '2026-2-3', '2026-13-01', '26-01-01', '', 5, null]) expect(isDay(bad)).toBe(false);
  });
  it('adds days across month, year and leap boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDays('2025-02-28', 1)).toBe('2025-03-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2026-12-24', 0)).toBe('2026-12-24');
  });
  it('counts days between dates in both directions', () => {
    expect(daysBetween('2026-12-24', '2026-12-31')).toBe(7);
    expect(daysBetween('2026-12-31', '2026-12-24')).toBe(-7);
    expect(daysBetween('2024-01-01', '2025-01-01')).toBe(366);
  });
  it('knows the weekday (0 = Sunday)', () => {
    expect(weekdayOf('2026-12-24')).toBe(4);   // Thursday
    expect(weekdayOf('2026-12-27')).toBe(0);   // Sunday
    expect(weekdayOf('2026-11-01')).toBe(0);
    expect(weekdayOf('2026-12-26')).toBe(6);   // Saturday
  });
});

describe('timezones', () => {
  it('"today" depends on where you are: the same instant is different dates in different zones', () => {
    const t = Date.parse('2026-11-06T23:30:00Z');
    expect(dayInZone(t, 'Africa/Accra')).toBe('2026-11-06');
    expect(dayInZone(t, 'America/Los_Angeles')).toBe('2026-11-06');
    expect(dayInZone(t, 'Pacific/Auckland')).toBe('2026-11-07');      // UTC+13
    expect(dayInZone(t, 'Pacific/Kiritimati')).toBe('2026-11-07');    // UTC+14, the furthest ahead
    expect(dayInZone(Date.parse('2026-11-06T00:00:00Z'), 'America/Los_Angeles')).toBe('2026-11-05');
  });
  it('validates timezone names', () => {
    expect(isValidTimezone('Africa/Accra')).toBe(true);
    expect(isValidTimezone('UTC')).toBe(true);
    expect(isValidTimezone('Mars/Base')).toBe(false);
  });
  it('converts wall-clock time to an instant, including half-hour zones and no-DST zones', () => {
    expect(iso(zonedToUtc('2026-11-06', 9, 0, 'Africa/Accra'))).toBe('2026-11-06T09:00:00.000Z');
    expect(iso(zonedToUtc('2026-06-01', 9, 0, 'Asia/Kolkata'))).toBe('2026-06-01T03:30:00.000Z');
  });
  it('follows daylight saving: 09:00 in New York is 13:00Z in summer and 14:00Z in winter', () => {
    expect(iso(zonedToUtc('2026-07-01', 9, 0, 'America/New_York'))).toBe('2026-07-01T13:00:00.000Z');
    expect(iso(zonedToUtc('2026-12-01', 9, 0, 'America/New_York'))).toBe('2026-12-01T14:00:00.000Z');
  });
  it('a skipped local time (spring forward) moves forward past the gap; a repeated one (fall back) takes the earlier instant', () => {
    expect(iso(zonedToUtc('2026-03-08', 2, 30, 'America/New_York'))).toBe('2026-03-08T07:30:00.000Z');   // 03:30 EDT
    expect(iso(zonedToUtc('2026-11-01', 1, 30, 'America/New_York'))).toBe('2026-11-01T05:30:00.000Z');   // first 01:30 (EDT)
  });
  it('round-trips: converting a wall time to an instant and back shows the same wall time', () => {
    const zones = ['Africa/Accra', 'America/New_York', 'Europe/London', 'Asia/Kolkata', 'Pacific/Auckland', 'Australia/Lord_Howe'];
    for (const tz of zones)
      for (let d = 0; d < 400; d += 7) {
        const day = addDays('2026-01-01', d);
        const back = localParts(zonedToUtc(day, 10, 15, tz), tz);
        // 10:15 is never inside a DST gap in these zones, so it must come back unchanged
        expect([tz, back.day, back.hh, back.mm]).toEqual([tz, day, 10, 15]);
      }
  });
  it('a calendar day is 25 hours long when clocks go back and 23 when they go forward', () => {
    const len = (day: string) => { const [a, b] = dayBounds(day, 'America/New_York'); return (b - a) / 3_600_000; };
    expect(len('2026-11-01')).toBe(25);
    expect(len('2026-03-08')).toBe(23);
    expect(len('2026-06-15')).toBe(24);
    const [a, b] = dayBounds('2026-12-24', 'Africa/Accra');
    expect([iso(a), iso(b)]).toEqual(['2026-12-24T00:00:00.000Z', '2026-12-25T00:00:00.000Z']);
  });
});
