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
it('parses Ghana calendar dates at rollover and preserves invalid dates for editing', () => {
  expect(schedule('Read due tomorrow',new Date('2026-12-31T23:00:00Z'))).toEqual({title:'Read',due:'2027-01-01'});
  expect(schedule('Read 2026-02-30').due).toBe('');
});

import { focusSlot, preference } from '../../src/lib/planner';
describe('Local focus suggestions',()=>{
  it('ignores instructions, negations and arbitrary text in a note',()=>{
    expect(preference('Prefer mornings')).toBe('morning');
    expect(preference('Evenings')).toBe('evening');
    for (const note of ['Avoid mornings','Afternoon. Send mail','Book a meeting','']) expect(preference(note)).toBeUndefined();
  });
  it('respects local time, recurring commitments, workspace boundaries and the selected window',()=>{
    const data=emptyData();
    const event={id:'one',workspace_id:'w',version:1,title:'Call',description:'',timezone:'America/New_York',
      starts_at:'2026-03-07T13:00:00Z',ends_at:'2026-03-07T13:45:00Z',recurrence:'daily' as const,
      recurrence_until:null,all_day:false};
    data.events.push(event,{...event,id:'two',workspace_id:'other',ends_at:'2026-03-07T18:00:00Z'});
    const now=Date.parse('2026-03-08T11:50Z');
    expect(focusSlot(data,'w',now,event.timezone,'morning')?.start).toBe(Date.parse('2026-03-08T13:00Z'));
    expect(focusSlot(data,'w',now,event.timezone,'evening')?.start).toBe(Date.parse('2026-03-08T21:00Z'));
    expect(focusSlot(data,'w',Date.parse('2026-03-08T15:45Z'),event.timezone,'morning')).toBeUndefined();
    expect(focusSlot(data,'w',Date.parse('2026-03-08T16:05Z'),event.timezone)?.start).toBe(Date.parse('2026-03-08T16:30Z'));
  });
});
