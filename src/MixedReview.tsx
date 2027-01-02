import {useEffect,useRef,useState} from 'react';
import {eligible,validInput,verifiedLabels,type Tag} from '../supabase/functions/_shared/classify';
import {mixedPlan} from './lib/mixed';
import type {Workspace} from './lib/types';
import type {Item} from './lib/inbox';
import {supabase} from './lib/supabase';

export type Mixed={lines:string[];base:string;planning?:boolean};
export function MixedReview({source,spaces,ws,uid,ai,accept,close}:{
  source:Mixed;spaces:Workspace[];ws:string;uid:string;ai:boolean;
  accept:(items:Item[],text:string)=>boolean;close:()=>void;
}){
  const {lines,base}=source;
  const [tags,setTags]=useState(new Map<number,Tag>());
  const [selection,pick]=useState<number[]>([]);
  const [note,say]=useState('');
  const [busy,setBusy]=useState(false);
  const active=useRef<AbortController>();
  useEffect(()=>()=>active.current?.abort(),[]);
  const {items,text}=mixedPlan(lines,base,spaces,tags);
  const selected=lines.filter((_,i)=>selection.includes(i));
  const message=selected.join('\n');
  function stop(){
    active.current?.abort();active.current=undefined;setBusy(false);say('Stopped. A sent request may count toward the limit.');
  }
  async function classify(){
    if(!validInput(message)||active.current||!navigator.onLine||!ai)return;
    const controller=new AbortController();active.current=controller;setBusy(true);say('');
    try{
      if((await supabase.auth.getSession()).data.session?.user.id!==uid||controller.signal.aborted)throw Error();
      const {data,error}=await supabase.functions.invoke('gai',{signal:controller.signal,
        body:{classify:true,workspace:ws,message,rid:crypto.randomUUID()}});
      if(error){
        const code=error.context?.status;
        say((code===429?'Budget or request limit reached.':code===400||code===413?'Selected text rejected. Try fewer or shorter lines.':code===401||code===403?'Check sign-in and workspace access.':'Luna did not return usable labels.')+' Local review is available. Nothing retried.');
        return;
      }
      if(controller.signal.aborted)return;
      const labels=verifiedLabels(data,selected.length);
      const map=new Map<number,Tag>();
      lines.forEach((_,i)=>{if(selection.includes(i))map.set(i,labels.shift()!)});
      setTags(map);pick([]);say('Luna labeled the selected lines. Check the drafts before saving.');
    }catch{if(!controller.signal.aborted)say('Classification unavailable. You can still review locally. Nothing retried.')}
    finally{if(active.current===controller){active.current=undefined;setBusy(false)}}
  }
  return <section className="mixedPlan">
    {!source.planning&&<p>{text}</p>}
    {items.length>0&&<button disabled={busy||items.length>20} onClick={()=>{
      if(!accept(items,text))say('Check for existing drafts and space in Actions. Nothing added.');
    }}>Review in Actions</button>}
    {items.length>20&&<p>Split the list into groups of up to 20.</p>}
    <button disabled={busy} onClick={close}>Dismiss</button>
    {ai&&lines.some(eligible)&&<details>
      <summary>Optional · Sort selected lines with Luna</summary>
      <p>Choose only lines safe to share with OpenAI. No chat history, memory or app records attached. One paid request under your $3 monthly cap.</p>
      {lines.map((s,i)=>eligible(s)&&<label key={i} style={{display:'block',paddingBlock:6}}>
        <input type="checkbox" disabled={busy} checked={selection.includes(i)}
          onChange={e=>pick(e.target.checked?[...selection,i]:selection.filter(n=>n!==i))}/> {s}
      </label>)}
      {busy?<button onClick={stop}>Stop sorting</button>:<button disabled={!validInput(message)||!navigator.onLine} onClick={classify}>Send selected lines once</button>}
      {message&&!validInput(message)&&<p>Select fewer lines.</p>}
    </details>}
    {note&&<p>{note}</p>}
  </section>
}
