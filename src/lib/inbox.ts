import { schedule } from './planner';
import { isDay } from './dates';
import type { Data, Entity } from './types';
import { pesewas } from './finance';

export const types = [
  'Review',
  'Task',
  'Goal',
  'Project',
  'Milestone',
  'Event',
  'Habit',
  'Thought',
  'Idea',
  'Income',
  'Expense',
] as const;
export type Kind = (typeof types)[number];
export type Item = {
  id: string;
  kind: Kind;
  title: string;
  day: string;
  time: string;
  minutes: string;
  amount: string;
  link: string;
  days: string;
  destination?: string;
  suggested?: boolean;
  chosen: boolean;
};
export type Batch = { text: string; items: Item[]; defaultId?: string; busy?: boolean; results?: string[] };
export type MoneyDraft = {
  kind: 'expense' | 'income';
  amount: string;
  title: string;
  day: string;
  id: string;
};
export const blank: Batch = { text: '', items: [] };

export function split(text: string, now = new Date()): Item[] {
  return text
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((line) => {
      const m =
        /^(?:(?:please )?(?:add|create) (?:a )?)?(task|goal|project|milestone|event|habit|thought|idea|income|expense)(?:\s*:\s*|\s+)(.+)$/i.exec(
          line,
        );
      const kind = types.find((k) => k.toLowerCase() === m?.[1].toLowerCase()) ?? 'Review';
      let title = m?.[2].trim() || line,
        day = '',
        time = '',
        amount = '';
      if (kind === 'Income' || kind === 'Expense') {
        const money = /^(?:GHS\s*)?(\d+(?:\.\d{1,2})?)\s+(.+)$/i.exec(title);
        if (money) {
          amount = money[1];
          title = money[2];
        }
      }
      if (kind === 'Event') {
        const at = /^(.+?)\s+(?:at\s+)?([01]\d|2[0-3]):([0-5]\d)$/i.exec(title);
        if (at) {
          title = at[1];
          time = at[2] + ':' + at[3];
        }
      }
      if (['Task', 'Event', 'Goal', 'Income', 'Expense'].includes(kind)) {
        const parsed = schedule(title, now);
        day = parsed.due;
        title = parsed.title;
      }
      return {
        id: crypto.randomUUID(),
        kind,
        title,
        day,
        time,
        amount,
        minutes: '',
        link: '',
        days: '',
        chosen: false,
      };
    });
}

export function moneyDraft(i: Item): MoneyDraft | undefined {
  if (
    (i.kind !== 'Income' && i.kind !== 'Expense') ||
    !i.title.trim() ||
    i.title.trim().length > 100 ||
    !isDay(i.day)
  )
    return;
  try {
    if (pesewas(i.amount) <= 0n) return;
  } catch {
    return;
  }
  return {
    kind: i.kind === 'Income' ? 'income' : 'expense',
    title: i.title.trim(),
    day: i.day,
    amount: i.amount,
    id: i.id,
  };
}
export function proposal(
  i: Item,
  data: Data,
  ws: string,
): { entity: Entity; payload: Record<string, unknown> } | undefined {
  const title = i.title.trim();
  if (!title || title.length > 160 || /[\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(title)) return;
  if (i.day && !isDay(i.day)) return;
  const project = data.projects.find(
    (p) => p.id === i.link && p.workspace_id === ws && p.status === 'active',
  );
  switch (i.kind) {
    case 'Task':
      if (i.link && !project) return;
      return {
        entity: 'tasks',
        payload: { title, ...(i.day ? { due: i.day } : {}), ...(project ? { project_id: project.id } : {}) },
      };
    case 'Goal':
      return { entity: 'goals', payload: { title, ...(i.day ? { target_date: i.day } : {}) } };
    case 'Project':
      if (
        i.link &&
        !data.goals.some((g) => g.id === i.link && g.workspace_id === ws && g.status === 'active')
      )
        return;
      return { entity: 'projects', payload: { title, ...(i.link ? { goal_id: i.link } : {}) } };
    case 'Milestone':
      if (project) return { entity: 'milestones', payload: { title, project_id: project.id } };
      return;
    case 'Habit':
      if (['0123456', '12345', '06'].includes(i.days))
        return { entity: 'habits', payload: { title, weekdays: i.days.split('').map(Number) } };
      return;
    case 'Event': {
      if (
        !i.day ||
        !/^([01]\d|2[0-3]):[0-5]\d$/.test(i.time) ||
        !/^\d{1,4}$/.test(i.minutes) ||
        +i.minutes < 1 ||
        +i.minutes > 1440
      )
        return;
      const start = new Date(i.day + 'T' + i.time);
      if (
        !Number.isFinite(+start) ||
        start.getHours() !== +i.time.slice(0, 2) ||
        start.getMinutes() !== +i.time.slice(3)
      )
        return;
      const later = new Date(+start + 3600000);
      if (later.getHours() === start.getHours() && later.getMinutes() === start.getMinutes()) return;
      return {
        entity: 'events',
        payload: {
          title,
          starts_at: start.toISOString(),
          ends_at: new Date(+start + Number(i.minutes) * 60000).toISOString(),
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        },
      };
    }
  }
}
