import { describe, expect, it } from 'vitest';
import { conflictsWith, findOverlaps, overlaps } from '../../src/lib/overlap';
import type { EventLike, Occurrence } from '../../src/lib/recurrence';

const o = (eventId: string, start: number, end: number, extra: Partial<Occurrence> = {}): Occurrence => ({ eventId, index: 0, start, end, allDay: false, ...extra });
const ids = (pairs: { a: Occurrence; b: Occurrence }[]) => pairs.map(p => [p.a.eventId, p.b.eventId].sort().join('+')).sort();

describe('overlaps', () => {
  it('detects partial overlap, containment and identical intervals', () => {
    expect(overlaps(o('a', 0, 10), o('b', 5, 15))).toBe(true);
    expect(overlaps(o('a', 0, 10), o('b', 2, 4))).toBe(true);
    expect(overlaps(o('a', 3, 7), o('b', 3, 7))).toBe(true);
  });
  it('touching is not overlapping: one ends exactly when the next starts', () => {
    expect(overlaps(o('a', 0, 10), o('b', 10, 20))).toBe(false);
    expect(overlaps(o('a', 10, 20), o('b', 0, 10))).toBe(false);
  });
  it('a zero-length reminder overlaps only if its instant is inside the other, start included, end excluded', () => {
    expect(overlaps(o('r', 5, 5), o('b', 0, 10))).toBe(true);
    expect(overlaps(o('r', 0, 0), o('b', 0, 10))).toBe(true);
    expect(overlaps(o('r', 10, 10), o('b', 0, 10))).toBe(false);
    expect(overlaps(o('b', 0, 10), o('r', 5, 5))).toBe(true);
  });
  it('two reminders overlap only at the same instant', () => {
    expect(overlaps(o('r', 5, 5), o('s', 5, 5))).toBe(true);
    expect(overlaps(o('r', 5, 5), o('s', 6, 6))).toBe(false);
  });
});

describe('findOverlaps', () => {
  it('finds every clashing pair', () => {
    const r = findOverlaps([o('a', 0, 10), o('b', 5, 15), o('c', 12, 20), o('d', 30, 40)]);
    expect(ids(r)).toEqual(['a+b', 'b+c']);
  });
  it('all-day events are ignored unless asked for', () => {
    const list = [o('a', 0, 100, { allDay: true }), o('b', 10, 20)];
    expect(findOverlaps(list)).toHaveLength(0);
    expect(findOverlaps(list, { includeAllDay: true })).toHaveLength(1);
  });
  it('two occurrences of the same event are never reported against each other', () => {
    expect(findOverlaps([o('a', 0, 10), o('a', 5, 15)])).toHaveLength(0);
  });
  it('a reminder at the exact start of a meeting is reported, one at the exact end is not', () => {
    expect(ids(findOverlaps([o('m', 10, 20), o('r', 10, 10)]))).toEqual(['m+r']);
    expect(findOverlaps([o('m', 10, 20), o('r', 20, 20)])).toHaveLength(0);
    expect(ids(findOverlaps([o('r', 10, 10), o('m', 10, 20)]))).toEqual(['m+r']);
  });

  it('matches a brute-force check on 500 random sets (including reminders, ties and shared event ids)', () => {
    let seed = 12345;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    for (let round = 0; round < 500; round++) {
      const n = 2 + Math.floor(rnd() * 22);
      const occs: Occurrence[] = Array.from({ length: n }, (_, i) => {
        const start = Math.floor(rnd() * 40), len = rnd() < 0.2 ? 0 : 1 + Math.floor(rnd() * 12);
        return { eventId: `e${Math.floor(rnd() * (n * 0.8 + 1))}`, index: i, start, end: start + len, allDay: rnd() < 0.15 };
      });
      const want = new Set<string>();
      const live = occs.filter(x => !x.allDay);
      for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++)
        if (live[i].eventId !== live[j].eventId && overlaps(live[i], live[j])) want.add([live[i].index, live[j].index].sort((a, b) => a - b).join('-'));
      const got = new Set(findOverlaps(occs).map(p => [p.a.index, p.b.index].sort((a, b) => a - b).join('-')));
      expect([...got].sort(), `round ${round}`).toEqual([...want].sort());
      expect(findOverlaps(occs).length, `no duplicate pairs in round ${round}`).toBe(want.size);
    }
  });
});

describe('conflictsWith', () => {
  const evt = (id: string, starts: string, ends: string, extra: Partial<EventLike> = {}): EventLike =>
    ({ id, starts_at: starts, ends_at: ends, timezone: 'Africa/Accra', all_day: false, recurrence: null, recurrence_until: null, ...extra });
  const from = Date.parse('2026-12-01T00:00:00Z'), to = Date.parse('2027-01-01T00:00:00Z');
  // a one-off meeting on Wed 23 Dec, 10:00–11:00
  const existing = [evt('meeting', '2026-12-23T10:00:00Z', '2026-12-23T11:00:00Z')];

  it('finds the one repeat of a new weekly event that clashes, and the candidate is always side a', () => {
    const cand = evt('new', '2026-12-02T10:30:00Z', '2026-12-02T11:30:00Z', { recurrence: 'weekly' });   // Wednesdays 10:30
    const r = conflictsWith(cand, existing, from, to);
    expect(r).toHaveLength(1);
    expect(r[0].a.eventId).toBe('__candidate__');
    expect(r[0].b.eventId).toBe('meeting');
    expect(new Date(r[0].a.start).toISOString()).toBe('2026-12-23T10:30:00.000Z');
  });
  it('reports nothing when there is no clash', () => {
    expect(conflictsWith(evt('new', '2026-12-02T12:00:00Z', '2026-12-02T13:00:00Z', { recurrence: 'weekly' }), existing, from, to)).toHaveLength(0);
  });
  it('when editing an event it does not clash with its own saved copy', () => {
    const edited = evt('meeting', '2026-12-23T10:15:00Z', '2026-12-23T11:15:00Z');
    expect(conflictsWith(edited, existing, from, to)).toHaveLength(0);
  });
  it('clashes are only between the candidate and others, never among the others', () => {
    const others = [evt('x', '2026-12-10T09:00:00Z', '2026-12-10T11:00:00Z'), evt('y', '2026-12-10T10:00:00Z', '2026-12-10T12:00:00Z')];
    expect(conflictsWith(evt('new', '2026-12-11T09:00:00Z', '2026-12-11T10:00:00Z'), others, from, to)).toHaveLength(0);
  });
});
