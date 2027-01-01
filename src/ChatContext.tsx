import {useRef} from 'react';
import type {Line} from '../supabase/functions/_shared/talk';
export function ChatContext({limit,lines,set,disabled}:{limit:number;lines:Line[];set:(limit:number)=>void;disabled:boolean}){
  const panel=useRef<HTMLDialogElement>(null);
  return <>
    <button type="button" disabled={disabled} onClick={()=>panel.current?.showModal()}>Context {limit?lines.length+'/'+limit:'off'}</button>
    <dialog ref={panel} aria-label="Chat context" style={{width:'min(380px,90vw)',maxHeight:'70dvh',overflow:'auto',background:'var(--paper)',color:'var(--ink)',borderRadius:16,border:'1px solid var(--rule)'}}>
      <strong>Chat context</strong>
      <p>Choose how many recent messages Luna can receive with each question. Only eligible AI exchanges from this Talk session count. No saved history or app records. Check before sharing sensitive details.</p>
      <label>Messages to share <select value={limit} onChange={e=>set(Number(e.target.value))}>
        {[0,2,4,6].map(n=><option key={n} value={n}>{n||'Off'}</option>)}
      </select></label>
      {lines.map((l,i)=><p key={i}><b>{l.role==='user'?'You':'Gai'}</b> {l.content}</p>)}
      <button type="button" disabled={!lines.length} onClick={()=>set(-1)}>Clear context</button>{' '}
      <button type="button" onClick={()=>panel.current?.close()}>Done</button>
    </dialog>
  </>;
}
