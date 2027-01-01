import {stepRequest} from './steps';
import type {Data,Workspace} from './types';
import type {KV} from './kv';
import {dayBounds,planningZone} from './dates';
import {expandAll} from './recurrence';

// The account-scoped KV instance lives only as long as Home. Never persist freshness.
const refreshed=new WeakMap<KV,Map<string,number>>();
export function markSnapshot(kv:KV,id:string,at?:number){
  const times=refreshed.get(kv)??new Map<string,number>();
  refreshed.set(kv,times);
  if(at===undefined)times.delete(id);else times.set(id,at);
}
export function recent(kv:KV,id:string,now:number){
  const at=refreshed.get(kv)?.get(id);
  return at!==undefined&&at<=now&&now-at<900000;
}

export type AcrossProps={owned:Workspace[];visit:(id:string,plan:boolean)=>void};
type Counts={due:number;late:number;goals:number;milestones:number;events:number|null};
export type Snapshot={space:Workspace;age?:number;counts?:Counts};

export function counts(d:Pick<Data,'tasks'|'goals'|'milestones'|'events'>,id:string,day:string):Counts {
  const open=d.tasks.filter(t=>t.workspace_id===id&&!t.done);
  let events=null;
  if(Array.isArray(d.events)){
    try{events=expandAll(d.events.filter(e=>e.workspace_id===id),...dayBounds(day,planningZone)).length}
    catch{ /* Unknown is distinct from an empty calendar. */ }
  }
  return {
    due:open.filter(t=>t.due===day).length,
    late:open.filter(t=>t.due&&t.due<day).length,
    goals:d.goals.filter(g=>g.workspace_id===id&&g.status==='active'&&g.target_date&&g.target_date<=day).length,
    milestones:d.milestones.filter(m=>m.workspace_id===id&&!m.done&&m.due&&m.due<=day).length,
    events
  };
}

export async function snapshots(kv:KV,owned:Workspace[],active:string,data:Data,day:string,now:number){
  if(!owned.some(w=>w.id===active))return [];
  const excluded=await kv.get<string[]>('gai:context:excluded')??[];
  if(!Array.isArray(excluded)||excluded.includes(active))return [];
  const spaces=owned.filter(w=>!excluded.includes(w.id)).sort((a,b)=>Number(b.id===active)-Number(a.id===active));
  const rows:Snapshot[]=[];
  for(const space of spaces.slice(0,12)){
    const row:Snapshot={space};
    const key='data:'+space.id+':';
    try{
      const at=refreshed.get(kv)?.get(space.id);
      const [tasks,goals,milestones,events]=await Promise.all([
        kv.get<Data['tasks']>(key+'tasks'),kv.get<Data['goals']>(key+'goals'),
        kv.get<Data['milestones']>(key+'milestones'),kv.get<Data['events']>(key+'events')
      ]);
      if(tasks&&goals&&milestones){
        row.counts=counts(space.id===active?data:{tasks,goals,milestones,events:events!},space.id,day);
        if(at && at<=now && at===refreshed.get(kv)?.get(space.id))row.age=Math.floor((now-at)/60000);
      }
    }catch{ /* fail closed on missing storage */ }
    rows.push(row);
  }
  const priority=(r:Snapshot)=>r.counts?r.counts.late+r.counts.due+r.counts.goals+r.counts.milestones:-1;
  return rows.sort((a,b)=>priority(b)-priority(a));
}

export function followUp(input:string){
  if(stepRequest(input))return 'steps';
  const s=input.toLowerCase().replace(/’/g,"'").trim().replace(/[.?!]+$/,'');
  if(/^(?:show |check |summari[sz]e )?(?:all |across |across all |other |my )+(?:my )?workspaces$|^(?:what.*|plan.*) (?:across|in) (?:all |my |other )+workspaces$/.test(s))return 'across';
  if(/^(what about (the )?(others|other workspaces)|and the others)$/.test(s))return 'across';
  if(/^(what did (we|i|you) (just )?(do|change|queue|complete|cancel)|did (it|that|they) (work|save|sync)|what happened)$/.test(s))return 'status';
  if(/^(what did we talk about|what were we (discussing|talking about)|what did i (just )?(ask|say)|where were we)$/.test(s))return 'recap';
  if(/^(what('s| is) next|what should i (do|focus on)( next)?|plan my day)$/.test(s))return 'focus';
  if(/^(recap|catch me up|what('s| is) unfinished|what did (we|i) leave unfinished|where did we leave off|pick up where we left off|continue where we left off)$/.test(s))return 'resume';
  if(/^(when|when should i (do|start) (it|that)|what time|find (me )?a time)$/.test(s))return 'when';
  if(/^(what (context|memory) are you using|what do you remember about me)$/.test(s))return 'context';
  if(/^(i (just )?(finished|did|completed) (it|that)|done|mark (it|that) (as )?done|complete (it|that))$/.test(s))return 'finished';
  if(/^(hi|hello|hey)( gai)?$/.test(s))return 'focus';
  if(/^(do (it|that)( again)?|mark (it|them) (as )?done|complete (it|them)|yes|confirm|repeat that)$/.test(s))return 'clarify';
}
