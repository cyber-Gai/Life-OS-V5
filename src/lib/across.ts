import {isDue} from './habits';
import {openGoal} from './progress';
import type {PriorityItem} from './checkin';
import {stepRequest} from './steps';
import type {Data,Workspace} from './types';
import type {KV} from './kv';
import {dayBounds,planningZone} from './dates';
import {expandAll} from './recurrence';

// The account-scoped KV instance lives only as long as Home. Never persist freshness.
export const views=new WeakMap<KV,Map<string,{at:number;day:string;data:Data}|null>>();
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

export type AcrossProps={owned:Workspace[];visit:(id:string,plan:boolean|'tasks')=>void};
type Counts={due:number;late:number;goals:number;milestones:number;events:number|null};
export type Snapshot={habit?:string;priorities?:PriorityItem[];windows?:{start:number;end:number}[];space:Workspace;age?:number;counts?:Counts;busy?:{start:number;end:number}[];nextDue?:string;highlights?:string[]};

export function counts(d:Pick<Data,'tasks'|'goals'|'milestones'|'events'> & Partial<Pick<Data,'projects'>>,id:string,day:string):Counts {
  const open=d.tasks.filter(t=>t.workspace_id===id&&!t.done);
  let events=null;
  if(Array.isArray(d.events)){
    try{events=expandAll(d.events.filter(e=>e.workspace_id===id),...dayBounds(day,planningZone)).length}
    catch{ /* Unknown is distinct from an empty calendar. */ }
  }
  return {
    due:open.filter(t=>t.due===day).length,
    late:open.filter(t=>t.due&&t.due<day).length,
    goals:d.goals.filter(g=>g.workspace_id===id&&openGoal(g,d)&&g.target_date&&g.target_date<=day).length,
    milestones:d.milestones.filter(m=>m.workspace_id===id&&!m.done&&m.due&&m.due<=day).length,
    events
  };
}

export async function snapshots(kv:KV,owned:Workspace[],active:string,data:Data,day:string,now:number,through?:string,details=false,brief=false){
  if(!owned.some(w=>w.id===active))return [];
  const excluded=await kv.get<string[]>('gai:context:excluded')??[];
  if(!Array.isArray(excluded)||excluded.includes(active))return [];
  const spaces=owned.filter(w=>!excluded.includes(w.id)).sort((a,b)=>Number(b.id===active)-Number(a.id===active));
  const rows:Snapshot[]=[];
  for(const space of spaces.slice(0,12)){
    const row:Snapshot={space};
    const key='data:'+space.id+':';
    try{
      const map=views.get(kv);
      const remote=space.id!==active?map?.get(space.id):undefined;
      if(space.id!==active&&map&&(!remote||remote.day!==day)){rows.push(row);continue}
      const at=remote?.at??refreshed.get(kv)?.get(space.id);
      const [tasks,goals,milestones,events,projects]=remote?[remote.data.tasks,remote.data.goals,remote.data.milestones,remote.data.events,remote.data.projects] as const:await Promise.all([
        kv.get<Data['tasks']>(key+'tasks'),kv.get<Data['goals']>(key+'goals'),
        kv.get<Data['milestones']>(key+'milestones'),kv.get<Data['events']>(key+'events'),kv.get<Data['projects']>(key+'projects')
      ]);
      if(tasks&&goals&&milestones){
        const source=space.id===active?data:{tasks,goals,milestones,events:events!,projects};
        const routines=remote?.data??(active===space.id?data:null);
        if(routines)row.habit=routines.habits.find(h=>h.workspace_id===space.id&&isDue(h,day)&&
          !routines.habit_logs.some(l=>l.workspace_id===space.id&&l.habit_id===h.id&&l.day===day&&l.done))?.title;
        row.counts=counts(source,space.id,day);
        if(brief){
          const here=(t:{workspace_id:string})=>t.workspace_id===space.id;
          row.priorities=[
            ...source.tasks.filter(t=>here(t)&&!t.done&&t.due).map(t=>({id:t.id,title:t.title,due:t.due!,rank:{High:0,Medium:2,Low:3}[t.priority]??2,goal:false})),
            ...source.goals.filter(g=>here(g)&&openGoal(g,source)&&g.target_date).map(g=>({id:g.id,title:g.title,due:g.target_date!,rank:1,goal:true})),
            ...source.milestones.filter(m=>here(m)&&!m.done&&m.due).map(m=>({id:m.id,title:m.title,due:m.due!,rank:1,goal:true}))
          ];
          if(row.counts.events!==null)row.windows=expandAll(source.events.filter(here),...dayBounds(day,planningZone))
            .filter(e=>!e.allDay).map(({start,end})=>({start,end}));
        }
        if(details){
          const inScope=(t:{workspace_id:string})=>t.workspace_id===space.id;
          const open=source.tasks.filter(t=>inScope(t)&&!t.done)
            .sort((a,b)=>(a.due??'9999').localeCompare(b.due??'9999'));
          const goals=source.goals.filter(g=>inScope(g)&&openGoal(g,source));
          row.highlights=[
            ...open.slice(0,3).map(t=>'Task · '+t.title+(t.due?' · '+t.due:'')),
            ...goals.slice(0,2).map(g=>'Goal · '+g.title+(g.target_date?' · '+g.target_date:'')),
          ];
          if(row.counts.events){
            const scoped=source.events.filter(inScope);
            for(const event of expandAll(scoped,...dayBounds(day,planningZone)).slice(0,3)){
              const label=remote?undefined:scoped.find(e=>e.id===event.eventId)?.title;
              if(label)row.highlights.push('Today · '+label);
            }
          }
        }
        if(through){
          const inScope=(t:{workspace_id:string})=>t.workspace_id===space.id;
          const dates=[
            ...source.tasks.filter(t=>inScope(t)&&!t.done).map(t=>t.due),
            ...source.milestones.filter(m=>inScope(m)&&!m.done).map(m=>m.due),
            ...source.goals.filter(g=>inScope(g)&&openGoal(g,source)).map(g=>g.target_date)
          ].filter((d):d is string=>!!d&&d<=through).sort();
          row.nextDue=dates[0];
          row.counts.due=source.tasks.filter(t=>inScope(t)&&!t.done&&t.due&&t.due>=day&&t.due<=through).length;
          row.counts.goals=source.goals.filter(g=>inScope(g)&&openGoal(g,source)&&g.target_date&&g.target_date<=through).length;
          row.counts.milestones=source.milestones.filter(m=>inScope(m)&&!m.done&&m.due&&m.due<=through).length;
          if(Array.isArray(events)){
            row.busy=expandAll(source.events.filter(inScope),dayBounds(day,planningZone)[0],dayBounds(through,planningZone)[1])
              .map(({start,end})=>({start,end}));
            row.counts.events=row.busy.length;
          }
        }
        if(at && at<=now && (remote?map?.get(space.id)===remote:at===refreshed.get(kv)?.get(space.id)))row.age=Math.floor((now-at)/60000);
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
  const plan=/^(?:(?:can|could|would) you )?(?:please )?(?:help me |let's )?(?:plan|organize|organise|map out|prioritize|prioritise)(?: for)? (?:my |the |this )?(today|day|week)(?: across (?:all |my )?workspaces)?$/.exec(s);
  if(/^(?:(?:show|list|check)(?: me)? |what are )?(?:all (?:of )?)?(?:my )?(?:tasks|goals|commitments)(?: (?:for )?today)?(?: across (?:all |my )?workspaces)?$/.test(s)&&s!=='show my tasks')return 'across';
  if(plan)return plan[1]==='week'?'week':'day';
  if(/^(?:what about |and )(?:this |my |the )?week$/.test(s))return 'week';
  if(/^(?:what about |and )(today|my day)$/.test(s))return 'day';
  if(/^(?:show |check |summari[sz]e )?(?:all |across |across all |other |my )+(?:my )?workspaces$|^(?:what.*|plan.*) (?:across|in) (?:all |my |other )+workspaces$/.test(s))return 'across';
  if(/^(what about (the )?(others|other workspaces)|and the others)$/.test(s))return 'across';
  if(/^(what did (we|i|you) (just )?(do|change|queue|complete|cancel)|did (it|that|they) (work|save|sync)|what happened)$/.test(s))return 'status';
  if(/^(what did we talk about|what were we (discussing|talking about)|what did i (just )?(ask|say)|where were we)$/.test(s))return 'recap';
  if(/^(what('s| is) next|what should i (do|focus on)( next)?)$/.test(s))return 'focus';
  if(/^(recap|catch me up|what('s| is) unfinished|what did (we|i) leave unfinished|where did we leave off|pick up where we left off|continue where we left off)$/.test(s))return 'resume';
  if(/^(when|when should i (do|start) (it|that)|what time|find (me )?a time)$/.test(s))return 'when';
  if(/^(what (context|memory) are you using|what do you remember about me)$/.test(s))return 'context';
  if(/^(i (just )?(finished|did|completed) (it|that)|done|mark (it|that) (as )?done|complete (it|that))$/.test(s))return 'finished';

  if(/^(do (it|that)( again)?|mark (it|them) (as )?done|complete (it|them)|yes|confirm|repeat that)$/.test(s))return 'clarify';
}
