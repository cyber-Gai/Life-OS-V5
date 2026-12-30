import { addDays, type Day, weekdayOf } from './dates';
import type { Habit, HabitLog } from './types';

type Schedule = Pick<Habit, 'weekdays' | 'active'>;

/** Is the habit expected on this day? Inactive habits are never due. */
export const isDue = (h: Schedule, day: Day): boolean => h.active && h.weekdays.includes(weekdayOf(day));

/** The days a habit was ticked, from its log rows. Rows with done=false (unticked) do not count. */
export function doneDays(logs: readonly Pick<HabitLog, 'habit_id' | 'day' | 'done'>[], habitId: string): Set<Day> {
  const out = new Set<Day>();
  for (const l of logs) if (l.habit_id === habitId && l.done) out.add(l.day);
  return out;
}

/**
 * Current streak = consecutive DUE days, counting back from `today`, that were ticked.
 * - Days the habit is not scheduled are skipped (they neither extend nor break the streak).
 * - Today being unticked does not break it: the day is still open.
 * - Any earlier due day that was not ticked ends it.
 * - `since` (the habit's creation day) stops the walk so days before it cannot count as misses.
 */
export function currentStreak(h: Schedule, done: ReadonlySet<Day>, today: Day, since?: Day): number {
  let streak = 0;
  for (let i = 0; i < 3660; i++) {
    const d = addDays(today, -i);
    if (since && d < since) break;
    if (!isDue(h, d)) continue;
    if (done.has(d)) streak++;
    else if (d !== today) break;
  }
  return streak;
}

export interface Rate { due: number; done: number; pct: number | null }
/** Share of due days ticked within [from, to]. Today, if still unticked, is left out (not yet a miss); future days are ignored. */
export function completionRate(h: Schedule, done: ReadonlySet<Day>, from: Day, to: Day, today: Day, since?: Day): Rate {
  let due = 0, ok = 0;
  const start = since && since > from ? since : from;
  const end = to < today ? to : today;
  for (let d = start; d <= end; d = addDays(d, 1)) {
    if (!isDue(h, d)) continue;
    if (done.has(d)) { due++; ok++; }
    else if (d !== today) due++;
  }
  return { due, done: ok, pct: due ? Math.round((ok / due) * 100) : null };
}

/** Deterministic id for the check-off of (habit, day). Two devices ticking the same day produce the identical create. UUID v8 layout. */
export async function habitLogId(habitId: string, day: Day): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`lifeos:habit_log:v1:${habitId}:${day}`))).slice(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x80;   // version 8 (custom)
  bytes[8] = (bytes[8] & 0x3f) | 0x80;   // RFC 4122 variant
  const h = [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export function weekdaysLabel(weekdays: readonly number[]): string {
  const s = [...new Set(weekdays)].sort((a, b) => a - b);
  if (s.length === 7) return 'Every day';
  if (s.join() === '1,2,3,4,5') return 'Weekdays';
  if (s.join() === '0,6') return 'Weekends';
  return s.map(d => NAMES[d]).join(', ');
}
