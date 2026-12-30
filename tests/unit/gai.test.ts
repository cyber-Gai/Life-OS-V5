import { describe, expect, it, vi } from 'vitest';
import { reply } from '../../src/lib/gai';
import { emptyData } from '../../src/lib/types';

describe('Gai local commands', () => {
  it('only drafts titles and treats extra instructions as literal text', () => {
    expect(reply('Please add a task: Call Sam tomorrow', emptyData(), 'w').draft)
      .toEqual({ entity: 'tasks', title: 'Call Sam tomorrow' });
    expect(reply('create goal Run', emptyData(), 'w').draft).toEqual({ entity: 'goals', title: 'Run' });
  });
  it.each(['delete tasks', 'send mail', 'add task:', 'add goal ' + 'x'.repeat(161), 'add task a\nb', 'add task a\u202eb'])(
    'rejects %s', message => expect(reply(message, emptyData(), 'w').draft).toBeUndefined());
  it('filters stale workspace data', () => {
    const data = emptyData();
    data.tasks.push({ title: 'Hidden', workspace_id: 'other', id: '1', done: false, priority: 'Low',
      version: 1, due: null, milestone_id: null, project_id: null });
    expect(reply('what’s open?', data, 'w').text).toContain('Open tasks · 0');
    expect(reply('summary', data, 'other').text).toContain('Hidden');
  });
});

import { dailyPlan, schedule } from '../../src/lib/planner';

it('plans only outstanding tasks in scope and orders urgent work before future high priority', () => {
  const data = emptyData();
  const task = { id:'a',workspace_id:'w',version:1,title:'Test',due:'2026-02-10',
    priority:'Low' as const,done:false,project_id:null,milestone_id:null };
  data.tasks.push(task, {...task,id:'b',priority:'High'}, {...task,id:'c',due:'2026-02-09'},
    {...task,id:'d',priority:'High',due:'2026-03-01'}, {...task,done:true}, {...task,workspace_id:'other'});
  expect(dailyPlan(data,'w','2026-02-10').map(t=>t.id)).toEqual(['c','b','a','d']);
});
it('parses local calendar dates at rollover and preserves invalid dates for editing', () => {
  expect(schedule('Read due tomorrow',new Date(2026,11,31,23))).toEqual({title:'Read',due:'2027-01-01'});
  expect(schedule('Read 2026-02-30').due).toBe('');
});
