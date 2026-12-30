import { expandEvent, type EventLike, type Occurrence } from './recurrence';

export interface Overlap { a: Occurrence; b: Occurrence }

/**
 * Do two occurrences overlap in time? Intervals are half-open [start, end): one ending exactly when the next starts does NOT overlap.
 * A zero-length occurrence (a reminder) overlaps another only if its instant lies inside the other, start included.
 */
export function overlaps(a: Pick<Occurrence, 'start' | 'end'>, b: Pick<Occurrence, 'start' | 'end'>): boolean {
  const aZero = a.start === a.end, bZero = b.start === b.end;
  if (aZero && bZero) return a.start === b.start;
  if (aZero) return b.start <= a.start && a.start < b.end;
  if (bZero) return a.start <= b.start && b.start < a.end;
  return a.start < b.end && b.start < a.end;
}

/**
 * All overlapping pairs among occurrences. Sweep-line: O(n log n + pairs).
 * All-day events are informational and are left out unless asked for. Two occurrences of the same event are never paired.
 */
export function findOverlaps(occs: readonly Occurrence[], opts: { includeAllDay?: boolean } = {}): Overlap[] {
  const items = occs.filter(o => opts.includeAllDay || !o.allDay).sort((x, y) => x.start - y.start || x.end - y.end);
  const out: Overlap[] = [];
  let active: Occurrence[] = [];
  for (const cur of items) {
    // drop occurrences that ended before cur starts; a zero-length one at exactly cur.start must stay (it overlaps cur)
    active = active.filter(o => o.end > cur.start || (o.end === o.start && o.start === cur.start));
    for (const o of active) if (o.eventId !== cur.eventId && overlaps(o, cur)) out.push({ a: o, b: cur });
    active.push(cur);
  }
  return out;
}

/** Would a new or edited event clash with existing ones within [fromMs, toMs)? The candidate is always `a` in each pair. */
export function conflictsWith(candidate: EventLike, others: readonly EventLike[], fromMs: number, toMs: number, opts: { includeAllDay?: boolean } = {}): Overlap[] {
  const SENTINEL = '__candidate__';
  const cand = expandEvent({ ...candidate, id: SENTINEL }, fromMs, toMs);
  const rest = others.filter(e => e.id !== candidate.id).flatMap(e => expandEvent(e, fromMs, toMs));
  return findOverlaps([...cand, ...rest], opts)
    .filter(p => (p.a.eventId === SENTINEL) !== (p.b.eventId === SENTINEL))
    .map(p => (p.a.eventId === SENTINEL ? p : { a: p.b, b: p.a }));
}
