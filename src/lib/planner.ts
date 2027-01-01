import {openGoal} from './progress';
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
  return halfHour(events,now,day,zone,from,to);
}

function halfHour(events:{start:number;end:number}[],now:number,day:string,zone:string,from:number,to:number){
  const stop=zonedToUtc(day,to,0,zone);
  const step=30*60000;
  for(let start=zonedToUtc(day,from,0,zone); start+step<=stop; start+=step) {
    if(start>=now && !events.some(e=>e.start<start+step && e.end>start))
      return {start,end:start+step};
  }
}

import type {Snapshot} from './across';
import {weekdayOf,planningClock} from './dates';

export function horizon(day:string,week:boolean){
  return week?addDays(day,(7-weekdayOf(day))%7):day;
}

export function dialoguePlan(rows:Snapshot[],data:Data,ws:string,now:number,week:boolean,online:boolean,prefer?:Preference){
  const day=localDay(0,new Date(now)), end=horizon(day,week);
  if(!rows.length)return {text:'I can’t verify workspace context here. Check Actions → Workspace context or reconnect.'};
  const lines=[(week?'Through Sunday · '+day+' – '+end:'Today · '+day)+' · Ghana'];
  const current=rows.find(r=>r.space.id===ws);
  const usable=(r:Snapshot)=>online&&!!r.counts&&r.age!==undefined&&r.age<15;
  const fresh=rows.filter(usable).sort((a,b)=>(a.nextDue??'z').localeCompare(b.nextDue??'z'));
  const unknown=rows.filter(r=>!usable(r)||!r.busy);
  const task=current&&usable(current)?dailyPlan(data,ws,day).filter(t=>t.due&&t.due<=end)
    .sort((a,b)=>a.due!.localeCompare(b.due!))[0]:undefined;
  const goal=current&&usable(current)?data.goals.filter(g=>g.workspace_id===ws&&openGoal(g,data)&&g.target_date&&g.target_date<=end)
    .sort((a,b)=>a.target_date!.localeCompare(b.target_date!))[0]:undefined;
  const other=fresh.find(r=>r.space.id!==ws&&r.nextDue);
  const earlier=other?.nextDue&&(!task||other.nextDue<=task.due!);
  if(earlier)lines.push('Check '+other.space.name+' before committing your time. Its earliest open deadline is '+other.nextDue+'.');
  if(task)lines.push('In '+current!.space.name+', try “'+task.title+'” · '+(task.due!<day?'overdue':task.due)+'.');
  if(goal)lines.push('Check progress on “'+goal.title+'” · target '+goal.target_date+'.');
  for(const r of fresh.filter(r=>r.nextDue||r.counts?.events).slice(0,4)){
    const n=r.counts!;
    const count=(num:number|null,label:string)=>num?num+' '+label+(num===1?'':'s'):'';
    const totals=[count(n.late,'overdue task'),n.due&&count(n.due,'task')+' due',count(n.goals,'goal target'),count(n.milestones,'milestone'),count(n.events,'local event')].filter(Boolean);
    lines.push(r.space.name+' · '+totals.join(', ')+(r.nextDue?' · earliest due '+r.nextDue:''));
  }
  if(!fresh.some(r=>r.nextDue)&&fresh.length)lines.push('No deadlines in the recent snapshots. Pick one active goal to move forward.');
  if(!online)lines.push('Offline. Reconnect to check current deadlines and times.');
  if(unknown.length)lines.push('Missing or stale schedule · '+unknown.slice(0,4).map(r=>r.space.name).join(', ')+(unknown.length>4?' and others':'')+'. Open those spaces to refresh.');
  if(!unknown.length&&task&&rows.length<12){
    const busy=fresh.flatMap(r=>r.busy!);
    const [from,to]=windows[prefer??'daytime'];
    let found=false;
    for(let date=day;date<=(task.due!<day?day:task.due!);date=addDays(date,1)){
      const slot=halfHour(busy,now,date,planningZone,from,to);
      if(slot){
        lines.push('Consider 30 minutes on '+date+' at '+planningClock(slot.start)+' Ghana time. Check your other plans first.');
        found=true;break;
      }
    }
    if(!found)lines.push('No clear half hour in the remaining planning window.');
  }
  if(rows.length>=12)lines.push('I stopped at 12 spaces, so I haven’t suggested a time.');
  lines.push('Up to 12 included spaces. Pending edits may be missing. Google Calendar is a separate read-only preview. Availability unverified.');
  return {text:lines.join('\n'),task};
}
