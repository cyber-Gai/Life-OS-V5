import { expect, it } from 'vitest';
import { emptyData } from '../../src/lib/types';
import { split, proposal, moneyDraft } from '../../src/lib/inbox';

const data = emptyData();
const now = new Date(2026, 11, 31, 23, 55);
const parse = (s: string) => split(s, now)[0];
it('requires review for ambiguous, unscheduled and unsupported items', () => {
  for (const i of split(
    'Call tomorrow\nThought: map\nIdea: club\nHabit: read\nEvent: meet tomorrow 15:00\nExpense: GHS 30 bus today\nMilestone: finish',
    now,
  )) {
    expect(i.chosen).toBe(false);
    expect(proposal(i, data, 'own')).toBeUndefined();
  }
});
it('parses only explicit dated lines, never queues money and requires real dates', () => {
  expect(proposal(parse('task: test tomorrow'), data, 'own')?.payload).toEqual({
    title: 'test',
    due: '2027-01-01',
  });
  const event = parse('Event: team call tomorrow at 15:30');
  expect(proposal({ ...event, minutes: '30' }, data, 'own')?.payload.starts_at).toBe(
    new Date(2027, 0, 1, 15, 30).toISOString(),
  );
  expect(proposal({ ...event, minutes: '30', day: '2027-02-30' }, data, 'own')).toBeUndefined();
  expect(moneyDraft(parse('Income: 15.25 work today'))?.amount).toBe('15.25');
  expect(moneyDraft(parse('Expense: -45 taxi today'))).toBeUndefined();
  expect(proposal({ ...parse('Habit: stretch'), days: '06' }, data, 'own')?.payload.weekdays).toEqual([0, 6]);
});
it('rejects stale and other-workspace parent references', () => {
  const d = emptyData();
  d.projects.push({
    id: 'p',
    version: 1,
    goal_id: null,
    title: 'Trip',
    workspace_id: 'one',
    status: 'active',
    target_date: null,
  });
  const item = { ...parse('milestone: pack'), link: 'p' };
  expect(proposal(item, d, 'one')?.payload.project_id).toBe('p');
  expect(proposal(item, d, 'two')).toBeUndefined();
  d.projects[0].status = 'paused';
  expect(proposal(item, d, 'one')).toBeUndefined();
});
