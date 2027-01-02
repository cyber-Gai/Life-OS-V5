import {checkIn} from './lib/checkin';
import {useEffect,useState} from 'react';
import type {KV} from './lib/kv';
import type {Data} from './lib/types';
import {snapshots,type AcrossProps,type Snapshot} from './lib/across';
import {localDay} from './lib/planner';

// Session only. No briefing text or task titles enter chat history.
const dismissed=new WeakMap<KV,Set<string>>();
export function Across({owned,visit,kv,active,data,compact=false,greeting=false,jump,project}:AcrossProps & {
  kv:KV;active:string;data:Data;compact?:boolean;greeting?:boolean;jump?:(id:string)=>void;project?:{id:string;label:string}
}){
  const [seen]=useState(()=>new Set(dismissed.get(kv)));
  const [,refresh]=useState(0);
  const [state,set]=useState<Snapshot[]>();
  useEffect(()=>{
    let seq=0;
    function check(){
      const n=++seq;
      if(document.hidden){set(undefined);return}
      snapshots(kv,owned,active,data,localDay(),Date.now(),undefined,!compact,compact).then(rows=>{
        if(n===seq)set(rows)
      }).catch(()=>{if(n===seq)set([])});
    }
    window.addEventListener('gai-view',check);
    check();
    const id=setInterval(check,60000);
    document.addEventListener('visibilitychange',check);window.addEventListener('gai-spaces',check);
    return ()=>{seq++;window.removeEventListener('gai-view',check);window.removeEventListener('gai-spaces',check);clearInterval(id);document.removeEventListener('visibilitychange',check)};
  },[owned,kv,active,data]);
  const brief=compact&&state?.length?checkIn(state,localDay(),Date.now()):undefined;
  useEffect(()=>{
    if(!greeting||!brief||(!brief.pick&&!brief.clash))return;
    const keys=dismissed.get(kv)??new Set<string>();
    keys.add('talk:'+brief.key);
    dismissed.set(kv,keys);
  },[kv,greeting,brief?.key]);
  const hello=greeting?<p>Hey, I’m here. How’s your day going?</p>:null;
  if(!state?.length&&compact)return hello;
  if(!state)return null;
  if(brief){
    const {pick,clash,coverage,due,key}=brief;
    const habit=state.find(r=>r.habit&&r.age!==undefined&&r.age<15&&(greeting||r.space.id!==active));
    const status=!navigator.onLine?'Offline · cached':state.some(r=>r.age===undefined||r.age>=15)?'Partial view':'Recent · under 15 min';
    const hidden=(greeting&&seen.has('talk:'+key))||dismissed.get(kv)?.has(key);
    const habitKey=JSON.stringify([key,habit?.space.id,habit?.habit]);
    if(!pick&&!clash&&habit&&!dismissed.get(kv)?.has(habitKey))return <section><p>One small win · {habit.habit} in {habit.space.name}</p><small>{status} · {coverage}. Google preview separate.</small><button onClick={()=>visit(habit.space.id,false)}>Review habits</button><button onClick={()=>{const keys=dismissed.get(kv)??new Set<string>();keys.add(habitKey);dismissed.set(kv,keys);refresh(n=>n+1)}}>Got it</button></section>;
    if(hidden||(!pick&&!clash))return greeting?hello:<small>{hidden?'You’re caught up on this check-in.':status+' · '+coverage+' · Google preview separate.'}</small>;
    return <section style={{overflowWrap:'anywhere'}}>
      <p>{pick&&<>I’d start with <b>{pick.title.slice(0,80)}{pick.title.length>80?'…':''}</b> · {pick.space.name}, {due}. </>}
      {clash&&<>Plans overlap at {clash.time} in {clash.a.name}{clash.a.id!==clash.b.id?' and '+clash.b.name:''}. Check both before committing.</>}</p>
      {habit&&pick&&!clash&&<small>After that · {habit.habit} in {habit.space.name}</small>}
      {pick&&pick.space.id===active&&project?.id===pick.id&&<small>{project.label}</small>}
      <small>{status} · Ghana · {coverage}. Google preview separate.</small>
      <div>
        {pick&&<button onClick={()=>pick.space.id===active&&!pick.goal&&jump&&pick.due<=localDay()?jump('priorities'):visit(pick.space.id,pick.goal?true:pick.due>localDay()?'tasks':false)}>
          {pick.space.id!==active?'Open '+pick.space.name:pick.goal?'Review goals':pick.due>localDay()?'Review plan':'Review tasks'}</button>}
        {clash&&<button onClick={()=>jump&&[clash.a.id,clash.b.id].includes(active)?jump('schedule'):visit(clash.a.id,false)}>Review overlap</button>}
        <button onClick={()=>{const keys=dismissed.get(kv)??new Set<string>();keys.add(key);dismissed.set(kv,keys);refresh(n=>n+1)}}>Got it</button>
      </div>
    </section>;
  }
  const rows=state;
  if(!rows.length)return <p>Context unavailable or excluded. Check Actions → Workspace context.</p>;
  return <details className="across" open>
    <summary>Across workspaces</summary>
    <small>Ghana today · Up to 12 owned spaces. Unavailable spaces may have pending edits. Local events only. Check before planning.</small>
    {rows.map(({space,age,counts:n,highlights,habit})=><section key={space.id}>
      <strong>{space.name}</strong>
      <small>{!n?'No snapshot':age===undefined?'Age unknown':(age>=15?'Stale · ':'')+(age<60?age+' min':Math.floor(age/60)+' h')+' ago'}</small>
      {n&&<p>Tasks · {n.due} today, {n.late} overdue<br/>Due or overdue · {n.goals} goals, {n.milestones} milestones<br/>Events today · {n.events??'unknown'}{age!==undefined&&age<15&&habit?' · Habit due: '+habit:''}</p>}
      {!!highlights?.length&&<details><summary>Local highlights · {space.name}</summary>
        {highlights.map((text,i)=><p key={i}>{text}</p>)}
      </details>}
      <button onClick={()=>visit(space.id,false)}>Open {space.name}</button>
      {!!n&&(n.goals+n.milestones>0)&&<button onClick={()=>visit(space.id,true)}>Review goals</button>}
    </section>)}
  </details>
}
