/** Calendar-date and timezone helpers. A "Day" is a plain calendar date string, YYYY-MM-DD, with no time and no zone. */
export type Day = string;

const MS_DAY = 86_400_000;
const toUtcMs = (d: Day) => Date.parse(`${d}T00:00:00Z`);
const fromUtcMs = (ms: number): Day => new Date(ms).toISOString().slice(0, 10);

export function isDay(s: unknown): s is Day {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const ms = toUtcMs(s);
  return Number.isFinite(ms) && fromUtcMs(ms) === s;   // rejects 2026-02-30 and 2026-13-01
}
export const addDays = (d: Day, n: number): Day => fromUtcMs(toUtcMs(d) + n * MS_DAY);
export const daysBetween = (a: Day, b: Day): number => Math.round((toUtcMs(b) - toUtcMs(a)) / MS_DAY);
/** 0 = Sunday … 6 = Saturday (same numbering as the database `weekdays` column). */
export const weekdayOf = (d: Day): number => new Date(toUtcMs(d)).getUTCDay();
export const daysInMonth = (year: number, month0: number): number => new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();

const dtf = new Map<string, Intl.DateTimeFormat>();
function formatter(tz: string): Intl.DateTimeFormat {
  let f = dtf.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    dtf.set(tz, f);
  }
  return f;
}
export function isValidTimezone(tz: string): boolean {
  try { formatter(tz); return true; } catch { return false; }
}

export interface LocalParts { day: Day; hh: number; mm: number }
/** The wall-clock date and time that an instant shows in a given timezone. */
export function localParts(ms: number, tz: string): LocalParts {
  const p: Record<string, string> = {};
  for (const x of formatter(tz).formatToParts(new Date(ms))) p[x.type] = x.value;
  return { day: `${p.year}-${p.month}-${p.day}`, hh: Number(p.hour), mm: Number(p.minute) };
}
/** The calendar date an instant falls on in a timezone ("today" for a person depends on where they are). */
export const dayInZone = (ms: number, tz: string): Day => localParts(ms, tz).day;

/** Offset of a timezone from UTC at an instant, in ms (positive = ahead of UTC). */
export function zoneOffsetMs(ms: number, tz: string): number {
  const p: Record<string, string> = {};
  for (const x of formatter(tz).formatToParts(new Date(ms))) p[x.type] = x.value;
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return asUtc - Math.floor(ms / 1000) * 1000;
}
/**
 * The instant at which a timezone's wall clock shows `day hh:mm`, handling daylight-saving changes:
 * - normal time: the one matching instant;
 * - ambiguous time (clocks go back, the hour happens twice): the EARLIER instant;
 * - nonexistent time (clocks go forward, the hour is skipped): the time is read with the pre-change offset, which moves it
 *   forward past the gap (02:30 on a spring-forward day becomes 03:30), the usual calendar behaviour.
 */
export function zonedToUtc(day: Day, hh: number, mm: number, tz: string): number {
  const wall = toUtcMs(day) + (hh * 60 + mm) * 60_000;       // the wall time, read as if it were UTC
  const before = zoneOffsetMs(wall - MS_DAY, tz), after = zoneOffsetMs(wall + MS_DAY, tz);
  const valid = [...new Set([before, after])].map(o => ({ o, at: wall - o })).filter(c => zoneOffsetMs(c.at, tz) === c.o).map(c => c.at);
  if (valid.length) return Math.min(...valid);
  return wall - before;
}
/** [start, end) of a calendar day in a timezone, as instants. */
export const dayBounds = (day: Day, tz: string): [number, number] => [zonedToUtc(day, 0, 0, tz), zonedToUtc(addDays(day, 1), 0, 0, tz)];

// Planning wall times use Ghana civil time independently of the browser or OS.
// Recurring events continue to expand using each record's original timezone.
export const planningZone = 'Africa/Accra';
export const planningClock = (ms:number) => new Date(ms).toLocaleTimeString('en-GB',{
  hour:'2-digit', minute:'2-digit', timeZone:planningZone,
});
export function planningStart(day:string,time:string) {
  if(!isDay(day)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))return;
  const [hh,mm]=time.split(':').map(Number);
  const ms=zonedToUtc(day,hh,mm,planningZone);
  const parts=localParts(ms,planningZone);
  if(parts.day===day&&parts.hh===hh&&parts.mm===mm)return new Date(ms);
}
