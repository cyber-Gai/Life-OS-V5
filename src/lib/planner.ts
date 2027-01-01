import type { Data, Priority } from './types';

export function localDay(offset = 0, date = new Date()) {
  return addDays(dayInZone(date.getTime(),planningZone),offset);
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

import { addDays, planningZone, dayBounds, dayInZone, zonedToUtc } from './dates';
import { expandAll } from './recurrence';

const windows = {
  morning: [8,12], afternoon: [12,17], evening: [17,21], daytime: [8,21],
} as const;
export type Preference = Exclude<keyof typeof windows,'daytime'>;

// Only a standalone preference is meaningful. Never interpret a note as a command.
export function preference(note:string):Preference|undefined {
  return /^(?:prefer |i (?:study|work|focus) best in )?(morning|afternoon|evening)s?\.?$/i.exec(note.trim())?.[1].toLowerCase() as Preference|undefined;
}

export function focusSlot(data:Data, workspace:string, now:number, zone:string, prefer?:Preference) {
  const day=dayInZone(now,zone);
  const [from,to]=windows[prefer ?? 'daytime'];
  const events=expandAll(data.events.filter(e=>e.workspace_id===workspace),...dayBounds(day,zone));
  const stop=zonedToUtc(day,to,0,zone);
  const step=30*60000;
  for(let start=zonedToUtc(day,from,0,zone); start+step<=stop; start+=step) {
    if(start>=now && !events.some(e=>e.start<start+step && e.end>start))
      return {start,end:start+step};
  }
}
