import { addDays, weekdayOf } from './dates';

export const kinds = {
  account: 'Account',
  category: 'Category',
  income: 'Income',
  expense: 'Expense',
  transfer: 'Transfer',
  adjust: 'Balance adjustment',
  void: 'Void entry',
};
export type Kind = keyof typeof kinds;
export type Entry = {
  id: string;
  kind: Kind;
  label: string;
  minor: string;
  balance: string | null;
  day: string;
  recorded: string;
  src: string | null;
  dest: string | null;
  category: string | null;
  original: string | null;
};

export function pesewas(text: string) {
  const match = /^(-?)(\d{1,10})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!match) throw Error('Use a GHS amount with up to ten digits and two decimal places.');
  return BigInt(match[1] + match[2] + (match[3] ?? '').padEnd(2, '0'));
}
export function money(n: bigint) {
  const abs = n < 0n ? -n : n;
  return (
    (n < 0n ? '−' : '') + (abs / 100n).toLocaleString('en-US') + '.' + String(abs % 100n).padStart(2, '0')
  );
}
export function period(day: string, weekly: boolean, offset: number) {
  if (weekly) {
    const start = addDays(day, offset * 7 - ((weekdayOf(day) + 6) % 7));
    return [start, addDays(start, 6)];
  }
  const year = Number(day.slice(0, 4)),
    month = Number(day.slice(5, 7)) - 1 + offset;
  return [1, 0].map((d) => new Date(Date.UTC(year, month + 1 - d, d)).toISOString().slice(0, 10));
}
export function totals(rows: Entry[], from: string, to: string) {
  const voided = new Map(rows.filter((r) => r.original).map((r) => [r.original, r]));
  const spend = new Map<string | null, bigint>();
  let income = 0n,
    expense = 0n,
    balance = 0n;
  for (const r of rows) {
    if (r.kind === 'account') {
      if (r.balance === null) throw Error('Incomplete snapshot');
      balance += BigInt(r.balance);
    }
    if (voided.has(r.id) || r.day < from || r.day > to) continue;
    if (r.kind === 'income') income += BigInt(r.minor);
    if (r.kind === 'expense') {
      expense += BigInt(r.minor);
      spend.set(r.category, (spend.get(r.category) ?? 0n) + BigInt(r.minor));
    }
  }
  return { income, expense, net: income - expense, spend, balance, voided };
}
