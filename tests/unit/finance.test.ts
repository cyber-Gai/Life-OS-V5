import { it, expect } from 'vitest';
import { pesewas, money, period, totals, type Entry } from '../../src/lib/finance';

it('keeps pesewas exact beyond JS number precision', () => {
  expect(pesewas('0.1') + pesewas('0.20')).toBe(30n);
  expect(money(pesewas('-1.01'))).toBe('−1.01');
  expect(money(9007199254740993n)).toBe('90,071,992,547,409.93');
  for (const bad of ['', '1e2', '0.001', '1,000', 'NaN', '10000000000']) expect(() => pesewas(bad)).toThrow();
});
it('uses Monday weeks and calendar months including leap days', () => {
  expect(period('2024-03-30', false, -1)).toEqual(['2024-02-01', '2024-02-29']);
  expect(period('2025-01-01', true, 0)).toEqual(['2024-12-30', '2025-01-05']);
});
it('excludes transfers, adjustments and later voids from historical cash flow', () => {
  const row: Entry = {
    id: '1',
    kind: 'income',
    day: '2025-01-01',
    minor: '750',
    label: '',
    src: 'a',
    dest: null,
    original: null,
    category: null,
    balance: null,
    recorded: '',
  };
  const r = totals(
    [
      row,
      { ...row, id: '2', kind: 'expense', minor: '200', category: 'c' },
      { ...row, id: '3', kind: 'transfer', dest: 'b' },
      { ...row, id: '4', kind: 'adjust' },
      { ...row, id: '5', kind: 'expense' },
      { ...row, id: '6', kind: 'void', original: '5', day: '2025-02-01' },
      { ...row, id: '7', day: '2025-02-01' },
    ],
    '2025-01-01',
    '2025-01-31',
  );
  expect([r.income, r.expense, r.net, r.spend.get('c')]).toEqual([750n, 200n, 550n, 200n]);
});
