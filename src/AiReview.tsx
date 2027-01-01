import {eligible,withExcerpt} from './lib/excerpt';
import {useEffect,useRef,useState} from 'react';
import './ai-review.css';

export type SelectedNote={revision:string;note:string};
export function AiReview({options,message,sol,memory,saving,edit,cancel,send}:{
  options:string[];message:string;sol:boolean;memory?:SelectedNote;saving:boolean;
  edit:()=>void;cancel:()=>void;send:(extra:string)=>void
}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [source,pick]=useState('');
  const [extra,change]=useState('');
  const [consent,approve]=useState(false);
  const invalid=!!source&&(!options.includes(source)||!eligible(extra)||!consent);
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
    {!memory&&options.length>0&&<label>Optional context
      <select value={source} onChange={e=>{pick(e.target.value);change(e.target.value);approve(false)}}>
        <option value="">None</option>
        {options.map(s=><option key={s} value={s}>{s}</option>)}
      </select></label>}
    {source&&<>
      <label>Edit excerpt<textarea rows={3} maxLength={240} value={extra} onChange={e=>{change(e.target.value);approve(false)}}/></label>
      {!options.includes(source)?<p role="alert">Source unavailable. Cancel and review again.</p>:
        !eligible(extra)&&<p role="alert">Remove sensitive details or choose None.</p>}
    </>}
    <strong>Your message</strong><pre>{withExcerpt(message,extra)}</pre>
    {memory?<><strong>Selected saved note</strong><pre>{memory.note}</pre></>:<p>No saved note selected.</p>}
    {source?<label><input type="checkbox" checked={consent} onChange={e=>approve(e.target.checked)}/> Share this excerpt once. Keep this exchange out of saved chat.</label>:
      <small>No earlier chat or workspace records added. {saving?'Your history settings may save this exchange.':''}</small>}
    {!online&&<p role="alert">Offline. Nothing sent.</p>}
    <div className="reviewControls">
      <button onClick={cancel}>Cancel</button>
      <button onClick={edit}>Edit message</button>
      <button className="primary" disabled={!online||invalid} onClick={()=>{
        if(sent.current||!navigator.onLine)return;
        sent.current=true;send(extra);
      }}>Send to AI</button>
    </div>
  </dialog>
}
