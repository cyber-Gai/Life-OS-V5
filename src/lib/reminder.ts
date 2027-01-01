import {addDays,isDay,weekdayOf} from './dates';
import type {Task} from './types';
import type {Mutation} from './outbox';

export const marker='Follow-up · ';
const days=['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
const date='(?:today|tomorrow|'+days.join('|')+'|[0-9]{4}-[0-9]{2}-[0-9]{2})';
const front=new RegExp('^(?:on )?('+date+')(?: (?:to|about) (.+))?$','i');
const back=new RegExp('^(?:to |about )?(.+?) (?:on )?('+date+')$','i');
const unclear=/\b(?:every|repeat|recurring|daily|weekly|monthly|yearly|weekdays|weekends|tonight|yesterday|next week|next month|morning|afternoon|evening|noon|midnight|today|tomorrow|sunday|monday|tuesday|wednesday|thursday|friday|saturday|at (?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)|at \d|\d{1,2}(:\d\d)?\s*(?:am|pm)|in \d+ (?:minutes?|hours?|days?))\b|\d+:\d+|\d{4}-\d\d-\d\d/i;
const valid=(s:string)=>s.length>0&&s.length<=160-marker.length&&!unclear.test(s)&&
  !/\b(?:next|this|by|on|every|at|and|or|for)$|\b(?:this|that|the) task\b|\b(?:it|that|them)$|\b(?:day after|each|every other|in an hour|fortnightly|hourly|annually|weekdays|weekends)\b/i.test(s)&&
  !/^(?:it|this|that|them|that task|this task|the task|do it|do that|follow-up · .*)[.!?]*$/i.test(s)&&
  !/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(s);
export type Reminder={day:string;due:string;title:string};
export function reminder(input:string,day:string,timedLabel=false){
  const s=input.trim().replace(/\s+/g,' ').replace(/[.!?]+$/,'').replace(/^(?:(?:can|could|would) you )?(?:please )?/i,'');
  if(/^(?:what did i ask you to remind me (?:about|of)|what are my (?:reminders|follow-ups)|(?:list|show)(?: me)?(?: my)? (?:reminders|follow-ups)|my reminders)$/i.test(s))return 'list';
  const m=/^(remind me|check (?:back |in )with me|set a reminder)\b *(.*)$/i.exec(s);
  if(!m)return;
  const a=front.exec(m[2]),b=back.exec(m[2]);
  const title=(a?a[2]:b?.[1])??(/^check/i.test(m[1])?'Check in':'');
  const token=(a?.[1]??b?.[2]??'').toLowerCase();
  const delta=(days.indexOf(token)-weekdayOf(day)+7)%7;
  const due=token==='today'?day:token==='tomorrow'?addDays(day,1):
    days.includes(token)&&delta?addDays(day,delta):token;
  if(!a&&/^(?:(?:to|about) )?(?:next|this|every|last|each|on|by|at|in) /i.test(m[2]))return 'clarify';
  // Only the already-separated label may refer to another day.
  const checked=timedLabel?title.replace(/\bfor (?:today|tomorrow|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/gi,'for plans'):title;
  if(title.length>160-marker.length||!valid(checked)||!isDay(due)||due<day||/^next$|^this$|^every$|^(?:to|about)$/i.test(title))return 'clarify';
  return {day,due,title};
}

export function pendingReminders(tasks:Task[],ws:string){
  return tasks.filter(t=>t.workspace_id===ws&&!t.done&&t.title.startsWith(marker)&&t.due)
    .sort((a,b)=>a.due!.localeCompare(b.due!));
}
export function canQueue(r:Reminder,ws:string,day:string,tasks:Task[],queue:Pick<Mutation,'workspaceId'|'payload'|'entity'>[]){
  const norm=(s:string)=>s.toLowerCase().replace(/\s+/g,' ').trim().replace(/^follow-up · /,'');
  const same=(title:unknown,due:unknown)=>typeof title==='string'&&norm(title)===norm(r.title)&&due===r.due;
  return r.day===day&&isDay(r.due)&&r.due>=day&&valid(r.title)&&
    !tasks.some(t=>t.workspace_id===ws&&same(t.title,t.due))&&
    !queue.some(m=>m.workspaceId===ws&&m.entity==='tasks'&&same(m.payload.title,m.payload.due));
}
