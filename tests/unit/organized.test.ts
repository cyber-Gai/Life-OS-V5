import { it, expect } from 'vitest';
import { organized } from '../../src/lib/organized';
const now = new Date(2026, 1, 8, 10);
const classify = (kind: string, quote: string) =>
  organized({ items: [{ kind, quote }] }, quote, true, now)[0];
it('extracts only literal user fields and never selects an item', () => {
  const items = [
    { kind: 'Goal', quote: 'My goal is a garden.' },
    { kind: 'Project', quote: 'Build beds;' },
    { kind: 'Milestone', quote: 'finish first bed.' },
    { kind: 'Event', quote: 'Meet tomorrow at 10:00 for 30 minutes' },
    { kind: 'Habit', quote: 'Water every day' },
    { kind: 'Thought', quote: 'Maybe try pots' },
    { kind: 'Idea', quote: 'Try compost' },
    { kind: 'Expense', quote: 'I spent GHS 12.50 today' },
  ];
  const result = organized({ items }, items.map((i) => i.quote).join('\n'), true, now);
  expect(result.map((i) => i.kind)).toEqual([
    'Goal',
    'Project',
    'Milestone',
    'Event',
    'Habit',
    'Review',
    'Idea',
    'Expense',
  ]);
  expect(result.every((i) => !i.chosen && !i.destination && !i.link)).toBe(true);
  expect(result[3]).toMatchObject({ time: '10:00', day: '2026-02-09', minutes: '30' });
  expect(result[4].days).toBe('0123456');
  expect(result[7]).toMatchObject({ amount: '12.50', day: '2026-02-08' });
  expect(classify('Income', 'received GHS 5 today').amount).toBe('5');
});
it('keeps ambiguity in review and refuses invented fields', () => {
  for (const msg of [
    'paid GHS 7 or GHS 8',
    'transfer GHS 20',
    'earned GHS 10',
    'spent GHS 2.999',
    'I paid 20',
  ])
    expect(classify('Expense', msg).kind).toBe('Review');
  expect(classify('Event', 'visit next Thursday').kind).toBe('Review');
  const quote = 'spent GHS 20';
  for (const edit of [
    { id: 'untrusted' },
    { destination: 'one' },
    { day: '2026-01-01' },
    { amount: '23' },
    { quote: 'spent GHS 30' },
  ])
    expect(() => organized({ items: [{ quote, kind: 'Expense', ...edit }] }, quote, true)).toThrow();
  expect(() => organized({ items: [{ quote, kind: 'Expense' }] }, quote, false)).toThrow();
});
