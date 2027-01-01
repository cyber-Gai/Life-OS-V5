import {openGoal} from './progress';
import type { Data } from './types';

export type Draft = { entity: 'tasks' | 'goals'; title: string };
export type Reply = { text: string; draft?: Draft };

export function reply(input: string, data: Data, workspace: string): Reply {
  const message = input.trim();
  if (/^(summary|what(['’]s| is) open\??|show my tasks)$/i.test(message)) {
    const open = data.tasks.filter(t => t.workspace_id === workspace && !t.done);
    const active = data.goals.filter(g => g.workspace_id === workspace && openGoal(g,data));
    const sample = open.slice(0, 3).map(t => '• ' + t.title);
    return { text: [`Open tasks · ${open.length}    Active goals · ${active.length}`, ...sample].join('\n') };
  }
  const match = /^(?:please +)?(?:add|create) +(?:a +)?(task|goal)(?: *: *| +)(.+)$/i.exec(message);
  const title = match?.[2].trim();
  if (!match || !title || title.length > 160 || /[\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(title))
    return { text: 'I couldn’t match that request. Open Plan to manage tasks or try “mark my tasks today as done”. For multiple ideas, use Brain dump.' };
  const task = match[1].toLowerCase() === 'task';
  return {
    text: task ? 'New task · No project or due date' : 'New goal · No target date',
    draft: { entity: task ? 'tasks' : 'goals', title },
  };
}
