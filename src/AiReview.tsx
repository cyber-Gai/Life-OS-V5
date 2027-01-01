import {useEffect,useRef,useState} from 'react';
import './ai-review.css';

export type SelectedNote={revision:string;note:string};
export function AiReview({message,sol,memory,saving,edit,cancel,send}:{
  message:string;sol:boolean;memory?:SelectedNote;saving:boolean;
  edit:()=>void;cancel:()=>void;send:()=>void
}){
  const dialog=useRef<HTMLDialogElement>(null);
  const sent=useRef(false);
  const [online,setOnline]=useState(navigator.onLine);
  useEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    const update=()=>setOnline(navigator.onLine);
    window.addEventListener('online',update);
    window.addEventListener('offline',update);
    return ()=>{el.close();window.removeEventListener('online',update);window.removeEventListener('offline',update)};
  },[]);
  return <dialog className="aiReview" ref={dialog} aria-labelledby="reviewName" onCancel={cancel}>
    <h2 id="reviewName">Review this AI request</h2>
    <p>OpenAI · {sol?'GPT-6.2 Sol':'GPT-6 Luna'} · One paid request · $3 monthly cap</p>
    <strong>Your message</strong><pre>{message}</pre>
    {memory?<><strong>Selected saved note</strong><pre>{memory.note}</pre></>:<p>No saved note selected.</p>}
    <small>No earlier chat or workspace records added. {saving?'Your history settings may save this exchange.':''}</small>
    {!online&&<p role="alert">Offline. Nothing sent.</p>}
    <div className="reviewControls">
      <button onClick={cancel}>Cancel</button>
      <button onClick={edit}>Edit message</button>
      <button className="primary" disabled={!online} onClick={()=>{
        if(sent.current||!navigator.onLine)return;
        sent.current=true;send();
      }}>Send to AI</button>
    </div>
  </dialog>
}
