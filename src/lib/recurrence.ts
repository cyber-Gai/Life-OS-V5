import { addDays, dayInZone, daysBetween, daysInMonth, isValidTimezone, localParts, zonedToUtc, type Day } from './dates';
import type { CalEvent } from './types';

export type EventLike = Pick<CalEvent, 'id' | 'starts_at' | 'ends_at' | 'timezone' | 'all_day' | 'recurrence' | 'recurrence_until'>;
export interface Occurrence { eventId: string; index: number; start: number; end: number; allDay: boolean }

const intersects = (start: number, end: number, from: number, to: number) =>
  start < to && (end > from || (end === start && start >= from));

/** The calendar date of the nth repeat. Monthly repeats keep the original day-of-month; short months use their last day (Jan 31 → Feb 28 → Mar 31). */
function nthDay(base: Day, n: number, rule: 'daily' | 'weekly' | 'monthly'): Day {
  if (rule === 'daily') return addDays(base, n);
  if (rule === 'weekly') return addDays(base, 7 * n);
  const y = +base.slice(0, 4), m = +base.slice(5, 7) - 1, d = +base.slice(8, 10);
  const total = y * 12 + m + n, ny = Math.floor(total / 12), nm = total % 12;
  return `${String(ny).padStart(4, '0')}-${String(nm + 1).padStart(2, '0')}-${String(Math.min(d, daysInMonth(ny, nm))).padStart(2, '0')}`;
}

/**
 * Occurrences of one event that intersect the instant range [fromMs, toMs).
 * Repeats keep the same WALL-CLOCK time in the event's timezone (a 09:00 class stays at 09:00 across daylight-saving changes)
 * and the same elapsed duration. `recurrence_until` is inclusive and is a date in the event's timezone.
 */
export function expandEvent(ev: EventLike, fromMs: number, toMs: number, limit = 1000): Occurrence[] {
  const startMs = Date.parse(ev.starts_at), endMs = Date.parse(ev.ends_at);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) return [];
  const tz = isValidTimezone(ev.timezone) ? ev.timezone : 'UTC';
  const dur = endMs - startMs;
  const mk = (index: number, start: number): Occurrence => ({ eventId: ev.id, index, start, end: start + dur, allDay: ev.all_day });

  if (!ev.recurrence) return intersects(startMs, endMs, fromMs, toMs) ? [mk(0, startMs)] : [];

  const base = localParts(startMs, tz);
  const rule = ev.recurrence;
  // Skip ahead: first index whose occurrence could still reach the range (one period of slack, plus the event's own length).
  const lowDay = dayInZone(fromMs - dur - 86_400_000, tz);
  let n = 0;
  if (lowDay > base.day) {
    if (rule === 'daily') n = daysBetween(base.day, lowDay) - 1;
    else if (rule === 'weekly') n = Math.floor(daysBetween(base.day, lowDay) / 7) - 1;
    else n = (+lowDay.slice(0, 4) * 12 + +lowDay.slice(5, 7)) - (+base.day.slice(0, 4) * 12 + +base.day.slice(5, 7)) - 1;
  }
  n = Math.max(0, n);

  const out: Occurrence[] = [];
  for (let guard = 0; guard < limit + 5000 && out.length < limit; guard++, n++) {
    const day = nthDay(base.day, n, rule);
    if (ev.recurrence_until && day > ev.recurrence_until) break;
    const start = zonedToUtc(day, base.hh, base.mm, tz);
    if (start >= toMs) break;
    if (intersects(start, start + dur, fromMs, toMs)) out.push(mk(n, start));
  }
  return out;
}

export function expandAll(events: readonly EventLike[], fromMs: number, toMs: number, limitPerEvent = 1000): Occurrence[] {
  return events.flatMap(e => expandEvent(e, fromMs, toMs, limitPerEvent)).sort((a, b) => a.start - b.start || a.end - b.end || a.eventId.localeCompare(b.eventId));
}
