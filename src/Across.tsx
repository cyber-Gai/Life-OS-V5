import {useEffect,useState} from 'react';
import type {KV} from './lib/kv';
import type {Data} from './lib/types';
import {snapshots,type AcrossProps,type Snapshot} from './lib/across';
import {localDay} from './lib/planner';

export function Across({owned,visit,kv,active,data,compact=false}:AcrossProps & {
  kv:KV;active:string;data:Data;compact?:boolean
}){
  const [state,set]=useState<Snapshot[]>();
  useEffect(()=>{
    let seq=0;
    function check(){
      const n=++seq;
      if(document.hidden){set(undefined);return}
      snapshots(kv,owned,active,data,localDay(),Date.now(),undefined,!compact).then(rows=>{
        if(n===seq)set(rows)
      }).catch(()=>{if(n===seq)set([])});
    }
    check();
    const id=setInterval(check,60000);
    document.addEventListener('visibilitychange',check);window.addEventListener('gai-spaces',check);
    return ()=>{seq++;window.removeEventListener('gai-spaces',check);clearInterval(id);document.removeEventListener('visibilitychange',check)};
  },[owned,kv,active,data]);
  if(!state)return null;
  const rows=state.filter(r=>!compact||r.space.id!==active);
  if(!rows.length)return compact?null:<p>Context unavailable or excluded. Check Actions → Workspace context.</p>;
  const first=rows[0], c=first.counts;
  const due=c && c.due+c.late+c.goals+c.milestones;
  return <details className="across" open={!compact}>
    <summary>{compact&&due?first.space.name+' · '+due+' due or overdue in snapshot':'Across workspaces'}</summary>
    <small>Ghana today · Up to 12 owned spaces. Other snapshots can miss pending edits. Local events only. Check before planning.</small>
    {rows.map(({space,age,counts:n,highlights})=><section key={space.id}>
      <strong>{space.name}</strong>
      <small>{!n?'No snapshot':age===undefined?'Age unknown':(age>=15?'Stale · ':'')+(age<60?age+' min':Math.floor(age/60)+' h')+' ago'}</small>
      {n&&<p>Tasks · {n.due} today, {n.late} overdue<br/>Due or overdue · {n.goals} goals, {n.milestones} milestones<br/>Events today · {n.events??'unknown'}</p>}
      {!!highlights?.length&&<details><summary>Local highlights · {space.name}</summary>
        {highlights.map((text,i)=><p key={i}>{text}</p>)}
      </details>}
      <button onClick={()=>visit(space.id,false)}>Open {space.name}</button>
      {!!n&&(n.goals+n.milestones>0)&&<button onClick={()=>visit(space.id,true)}>Review goals</button>}
    </section>)}
  </details>
}
