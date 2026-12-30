import type { Data, Priority } from './types';

export function localDay(offset = 0, date = new Date()) {
  return new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate() + offset)).toISOString().slice(0,10);
}

const rank: Record<Priority, number> = {High:0, Medium:1, Low:2};
export function dailyPlan(data: Data, workspace: string, today: string) {
  const open = data.tasks.filter(t => t.workspace_id === workspace && !t.done);
  const group = (due: string | null) => due && due < today ? 0 : due === today ? 1 : 2;
  open.sort((a,b) => group(a.due) - group(b.due) || rank[a.priority] - rank[b.priority] ||
    (a.due ?? '9999').localeCompare(b.due ?? '9999') || a.id.localeCompare(b.id));
  return open;
}

export function schedule(title: string, now = new Date()) {
  const match = /^(.+?)\s+(?:due\s+)?(today|tomorrow|\d{4}-\d{2}-\d{2})$/i.exec(title);
  if (!match) return {title,due:''};
  const value = match[2].toLowerCase();
  const due = value === 'today' ? localDay(0,now) : value === 'tomorrow' ? localDay(1,now) : value;
  const date = new Date(due);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0,10) !== due) return {title,due:''};
  return {title:match[1].trim(),due};
}
