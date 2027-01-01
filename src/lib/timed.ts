import {reminder} from './reminder';
import type {Data} from './types';
export type Timed={day:string;when:string;title:string;source:string;ws:string};
export function timed(input:string,day:string,ws:string,data:Data):Timed|string|undefined{
 const line=input.trim().replace(/\s+/g,' ').replace(/[.!?]+$/,'');
 if(reminder(line,day)!=='clarify'||!/\b(?:at\s+\d|\d{1,2}:\d\d|\d{1,2}\s*[ap]m)\b/i.test(line))return;
 const help='Please give one day and time, like “Remind me to pack tomorrow at 8am”. Use Ghana time. Nothing scheduled.';
 const clock=/\b(?:at )?(\d{1,2})(?::([0-5]\d))?\s*([ap]m)?\b/gi;
 const matches=[...line.matchAll(clock)].filter(m=>m[2]||m[3]||/^at /i.test(m[0]));
 if(matches.length!==1||/\b(?:following|next|every|each|daily|weekly|repeat|or|instead|before|after|between|until|GMT|UTC|PST|EST)\b/i.test(line))return help;
 const [part,h,m,period]=matches[0];
 if(period?(+h<1||+h>12):(!m||+h>23))return help;
 const r=reminder(line.replace(part,' ').replace(/\s*,\s*(?=to |about )/i,' ').trim(),day,true);
 if(!r||typeof r==='string')return help;
 const hour=period?+h%12+(/pm/i.test(period)?12:0):+h;
 const when=r.due+'T'+String(hour).padStart(2,'0')+':'+(m||'00');
 const ref=/^(?:my |the )?(task|habit)\b[: ]*(.*)$/i.exec(r.title);
 if(!ref)return {day,when,title:r.title,ws,source:'Talk'};
 const task=ref[1].toLowerCase()==='task';
 const rows=task?data.tasks.filter(t=>!t.done):data.habits.filter(h=>h.active);
 const found=rows.filter(t=>t.workspace_id===ws&&t.title.toLowerCase()===ref[2].trim().toLowerCase());
 if(found.length!==1)return 'Which '+ref[1]+'? Use the exact title of one active item in this workspace. Nothing scheduled.';
 return {day,when,title:found[0].title,ws,source:task?'Task':'Habit'};
}
