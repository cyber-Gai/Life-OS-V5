import {unchanged} from './complete';
import type {Data,Task} from './types';
import type {Mutation} from './outbox';

export type Source={task:Task;day:string};
const norm=(s:string)=>s.trim().toLowerCase().replace(/\s+/g,' ');
export function stepRequest(input:string){
  const s=norm(input).replace(/’/g,"'").replace(/[?!.]+$/,'').replace(/^(?:can you |could you )?(?:please )?/,'');
  if(/^(?:i'm overwhelmed|i feel overwhelmed|help me get started|where do i start)$/.test(s))return {kind:'start'} as const;
  const title=/^(?:break down |help me (?:get started|start) (?:on|with) |i'm overwhelmed by )(.+)$/.exec(s)?.[1]??/^break (.+) down$/.exec(s)?.[1];
  if(!title)return;
  return /^(it|this|that)( task)?$/.test(title)?{kind:'prior'} as const:{kind:'named',title} as const;
}
export function namedTask(tasks:Task[],ws:string,title:string){
  const rows=tasks.filter(t=>t.workspace_id===ws&&!t.done&&norm(t.title)===norm(title));
  return rows.length===1?rows[0]:undefined;
}
export function steps(title:string){
  const options=/^(write|draft|prepare)\b/i.test(title)?['Jot down the main point','Outline three points','Draft the opening lines']:
    /^(book|plan|organize|arrange)\b/i.test(title)?['List dates and constraints','Compare two options','Note one option to review']:
    /^(call|email|contact|message)\b/i.test(title)?['Write down the question','Draft a short opening','Check the details before reaching out']:
    /^(read|study|learn|review)\b/i.test(title)?['Choose one section','Spend five minutes on it','Write down one takeaway']:
    ['Define what finished looks like','List what you need to begin','Try the first part for five minutes'];
  return options.map(step=>step+' — '+(title.length>105?Array.from(title).slice(0,52).join('')+'…':title));
}

export function safeStep(source:Source,ws:string,day:string,data:Data,queue:Pick<Mutation,"entity"|"workspaceId"|"entityId"|"payload">[],payload:Record<string,unknown>){
  const row=source.task;
  const title=typeof payload.title==='string'?norm(payload.title):'';
  const project=payload.project_id;
  if(!title||source.day!==day||!unchanged(row,data.tasks,ws))return false;
  if(project&&!data.projects.some(p=>p.id===project&&p.workspace_id===ws&&p.status==='active'))return false;
  if(data.tasks.some(t=>t.workspace_id===ws&&!t.done&&norm(t.title)===title))return false;
  return !queue.some(m=>m.workspaceId===ws&&(
    (m.entity==='tasks'&&(m.entityId===row.id||norm(String(m.payload.title??''))===title))||
    (m.entity==='projects'&&m.entityId===project)));
}
