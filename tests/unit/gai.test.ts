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
