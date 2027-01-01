import {useEffect,useState} from 'react';
import type {Data} from './lib/types';
import type {KV} from './lib/kv';
import {recent} from './lib/across';
import {intentions} from './lib/recap';

export function Recap({questions,data,ws,kv,open,close}:{
  questions:string[];data:Data;ws:string;kv:KV;open:(id:string,goals:boolean)=>void;close:()=>void
}){
  const [,tick]=useState(0);
  useEffect(()=>{
    const refresh=()=>tick(n=>n+1);
    const timer=setInterval(refresh,15000);
    window.addEventListener('offline',refresh);
    window.addEventListener('online',refresh);
    return ()=>{clearInterval(timer);window.removeEventListener('offline',refresh);window.removeEventListener('online',refresh)};
  },[]);
  const fresh=()=>navigator.onLine&&recent(kv,ws,Date.now());
  const {items,uncertain}=intentions(fresh()?questions:[],data,ws);
  return <section className="theirs" aria-label="Pick up where we left off" aria-live="polite">
    {!questions.length?'I don’t have an earlier request here. Try Memory to revisit saved chat or device history.':
      !fresh()?'I can’t check what’s still open. Reconnect and refresh this workspace first.':
      items.length?'These open titles match requests you made here. Want to pick one back up?':
      'I couldn’t link a recent request to an open task or active goal here.'}
    {items.map(item=><p key={String(item.goal)+item.id}><button onClick={()=>{
      if(fresh())open(ws,item.goal);else tick(n=>n+1)
    }}>{item.goal?'Open goals':'Open tasks'} · {item.title}</button></p>)}
    {uncertain&&<p>I skipped missing or ambiguous matches. A preview alone doesn’t mean you saved it.</p>}
    <button onClick={close}>Dismiss recap</button>
  </section>
}
