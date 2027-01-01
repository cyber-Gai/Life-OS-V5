import type {Snapshot} from './across';
import {planningClock,addDays} from './dates';

export type PriorityItem={id:string;title:string;due:string;goal:boolean;rank:number};
export function checkIn(rows:Snapshot[],day:string,now:number){
 const fresh=rows.filter(r=>r.age!==undefined&&r.age<15&&r.counts);
 const limit=addDays(day,2);
 const picks=fresh.flatMap(r=>(r.priorities??[]).filter(p=>p.due<=limit)
   .map(p=>({...p,space:r.space})));
 const group=(due:string)=>due<day?0:due===day?1:2;
 picks.sort((a,b)=>group(a.due)-group(b.due)||(a.due>day?a.due.localeCompare(b.due):0)||a.rank-b.rank||a.due.localeCompare(b.due)||a.id.localeCompare(b.id));
 const pick=picks[0];
 const events=fresh.flatMap(r=>(r.windows??[]).filter(e=>e.end>now).map(e=>({...e,space:r.space}))).sort((a,b)=>a.start-b.start);
 let longest:typeof events[number]|undefined;
 let clash;
 for(const e of events){
   if(longest&&longest.end>e.start){
     clash={a:longest.space,b:e.space,time:planningClock(Math.max(e.start,Date.parse(day))),start:e.start};
     break;
   }
   longest=e;
 }
 const unknown=rows.filter(r=>!fresh.includes(r)||!r.windows);
 const coverage=unknown.length?'Unchecked local calendars · '+unknown.map(r=>r.space.name).join(', '):
   clash?'Local calendars only':'No remaining timed overlaps in local calendars';
 const due=pick&&(pick.due<day?'overdue':pick.due===day?'due today':pick.due===addDays(day,1)?'due tomorrow':'due '+pick.due);
 const key=JSON.stringify([day,pick?.space.id,pick?.id,pick?.due,clash?.a.id,clash?.b.id,clash?.start]);
 return {pick,clash,coverage,due,key};
}
