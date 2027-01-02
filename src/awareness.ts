import {useEffect} from 'react';
import {supabase} from './lib/supabase';
import type {KV} from './lib/kv';
import type {Workspace} from './lib/types';
import {fetchAll} from './lib/api';
import {localDay} from './lib/planner';
import {views} from './lib/across';
import type {Outbox} from './lib/outbox';

export function useAwareness(uid:string,kv:KV,owned:Workspace[],active:string,screen:string,outbox:Outbox){
 useEffect(()=>{
  if(!['agenda','gai'].includes(screen)||!owned.some(w=>w.id===active))return;
  const map:NonNullable<ReturnType<typeof views.get>>=new Map();
  views.set(kv,map);
  let request:AbortController|undefined;
  const changed=()=>window.dispatchEvent(new Event('gai-view'));
  async function load(){
   request?.abort();
   const controller=request=new AbortController();
   const {signal}=controller;
   map.clear();changed();
   if(document.hidden||!navigator.onLine)return;
   try{
    const excluded=await kv.get<string[]>('gai:context:excluded')??[];
    if(!Array.isArray(excluded)||excluded.includes(active)||signal.aborted)return;
    const pending=new Set((await outbox.list()).map(m=>m.workspaceId));
    const ids=owned.filter(w=>w.id!==active&&!excluded.includes(w.id)).slice(0,11).map(w=>w.id);
    for(const id of ids)map.set(id,null);
    if(!ids.length||signal.aborted||(await supabase.auth.getSession()).data.session?.user.id!==uid)return;
    const {data,error}=await supabase.from('workspaces').select('id').eq('owner_id',uid).in('id',ids).abortSignal(signal);
    if(error||signal.aborted)return;
    for(const id of ids){
     if(signal.aborted)return;
     if(pending.has(id)||!data?.some(r=>r.id===id))continue;
     try{
      const day=localDay();
      const result=await fetchAll(supabase,id,{signal,day});
      if(signal.aborted||day!==localDay()||(await supabase.auth.getSession()).data.session?.user.id!==uid)return;
      if(!signal.aborted)map.set(id,{data:result,at:Date.now(),day});
     }catch{/* Missing data remains unknown. */}
    }
   }catch{/* Fail closed. */}finally{if(!signal.aborted)changed()}
  }
  const events=['gai-spaces','online','offline','pageshow'];
  events.forEach(e=>window.addEventListener(e,load));
  document.addEventListener('visibilitychange',load);
  // Refresh only in a visible Today or Talk view. Never start sync or flush drafts.
  const refresh=window.setInterval(()=>{if(!document.hidden&&navigator.onLine)void load()},10*60*1000);
  void load();
  return ()=>{clearInterval(refresh);request?.abort();views.delete(kv);events.forEach(e=>window.removeEventListener(e,load));document.removeEventListener('visibilitychange',load)};
 },[uid,kv,owned,active,screen,outbox]);
}
