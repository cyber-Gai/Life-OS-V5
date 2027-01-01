import {openGoal} from './progress';
import {completion} from './complete';
import {reply} from './gai';
import {followUp} from './across';
import type {Data} from './types';

const norm=(s:string)=>s.trim().toLowerCase().replace(/\s+/g,' ');

// Saved words carry no authority. Only link to unique, still-open records.
export function intentions(questions:string[],data:Data,ws:string){
  const items:{id:string;title:string;goal:boolean}[]=[];
  const seen=new Set<string>();
  let uncertain=false;
  for(const q of questions.slice(-20).reverse()){
    if(followUp(q))continue;
    const action=completion(q);
    const draft=/^(?:please +)?(?:add|create) /i.test(q.trim())?reply(q,data,ws).draft:undefined;
    const name=draft?.title??(action?.kind==='title'?action.title:'');
    if(!name)continue;
    const goal=draft?.entity==='goals';
    const key=String(goal)+norm(name);
    if(seen.has(key))continue;
    seen.add(key);
    const matches=(goal?data.goals:data.tasks).filter(t=>t.workspace_id===ws&&norm(t.title)===norm(name));
    if(matches.length!==1){uncertain=true;continue}
    const t=matches[0];
    if(t.version<1||!t.version||('done' in t?t.done:!openGoal(t,data)))continue;
    items.push({id:t.id,title:t.title,goal});
    if(items.length===3)break;
  }
  return {items,uncertain};
}
