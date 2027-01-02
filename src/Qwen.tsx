import {useRef,useState,useEffect} from 'react';
import {device,launch,removeModel} from './lib/qwen';

type Line={role:'user'|'assistant';content:string};
export function Qwen(){
 const modal=useRef<HTMLDialogElement>(null);
 const active=useRef<AbortController>();
 const port=useRef<MessagePort>();
 const [status,say]=useState('');
 const [ready,set]=useState(false),[busy,lock]=useState(false);
 const [text,edit]=useState(''),[lines,show]=useState<Line[]>([]);
 useEffect(()=>()=>active.current?.abort(),[]);
 function stop(note:string){
  active.current?.abort();port.current=undefined;
  lock(false);set(false);say(note);
 }
 async function start(install:boolean){
  if(install&&!confirm('Download Qwen 0.5B on this browser? Allow 950 MB. GitHub and Hugging Face receive file requests only.'))return;
  stop('Checking device…');lock(true);
  const ctrl=active.current=new AbortController();
  const failed=()=>stop('Could not load or run Qwen. Check GPU, storage and cached files. No cloud fallback.');
  try{
   const reason=await device();
   if(ctrl.signal.aborted)return;
   if(reason)return stop(reason);
   say(install?'Downloading…':'Opening cached model…');
   const next=await launch(install,ctrl.signal,d=>{
    if(d.failed)return failed();
    if(d.installed){stop('Downloaded.');void start(false);return}
    if(d.ready){say('Offline · ready');lock(false);set(true);return}
    if(typeof d.text==='string'){
     show(old=>[...old,{role:'assistant' as const,content:d.text}].slice(-6));
     lock(false);say('Offline · ready');return;
    }
    if(Number.isFinite(d.progress))say((install?'Downloading':'Loading')+' · '+Math.round(100*d.progress)+'%');
   });
   if(!ctrl.signal.aborted)port.current=next;
  }catch{if(!ctrl.signal.aborted)failed()}
 }
 function send(){
  if(!ready||busy||!port.current||!text.trim())return;
  const question:Line={role:'user',content:text.trim()};
  if(/\b(?:who are you|what are you|what (?:is|['’]s) your (?:role|purpose|job)|what['’]s your (?:role|purpose|job)|your role|what can you do|are you (?:the |an? )?(?:developer|programmer)|did you (?:make|build|develop|create))\b/i.test(question.content)){
   show([...lines,question,{role:'assistant' as const,content:'I’m Gai’s offline assistant, powered by Qwen. I can brainstorm and explain things using this chat. I didn’t build LifeOS, and I can’t open records, browse, send messages or change anything.'}].slice(-6));
   edit('');return;
  }
  const previous=lines.slice(-2);
  const pair=previous.length===2&&previous[0].role==='user'&&previous[1].role==='assistant'?previous:[];
  lock(true);say('Thinking locally…');show([...lines,question]);edit('');
  port.current.postMessage([...pair,question]);
 }
 return <><button onClick={()=>modal.current?.showModal()}>Qwen · offline chat</button>
 <dialog ref={modal} style={{maxWidth:'min(90vw,520px)',background:'var(--paper)',color:'var(--ink)',borderRadius:18,border:0,overflowWrap:'anywhere'}}
 onClose={()=>{stop('');edit('');show([])}}>
 <h3>Qwen 0.5B · device only</h3>
 <p>Separate from Luna and Sol. Uses your last exchange here. No app records, actions or cloud fallback. Check dates and amounts yourself. Closing clears this chat.</p>
 {!ready&&!busy&&<><button onClick={()=>void start(false)}>Use cached Qwen</button>
 <button onClick={()=>void start(true)}>Download · allow 950 MB</button>
 <small>Chrome desktop · WebGPU with shader-f16. Files are shared on this browser.</small></>}
 {lines.map((l,i)=><p key={i} style={{whiteSpace:'pre-wrap'}}><b>{l.role==='user'?'You':'Qwen'} · </b>{l.content}</p>)}
 <p role="status">{status}</p>
 {ready&&<><textarea style={{width:'100%',fontSize:16}} aria-label="Message Qwen" maxLength={500} value={text} onChange={e=>edit(e.target.value)}/>
 <button disabled={busy||!text.trim()} onClick={send}>Ask Qwen offline</button></>}
 {busy&&<button onClick={()=>stop('Stopped. Remove files to clear partial downloads.')}>Cancel Qwen</button>}
 {!busy&&<button onClick={async()=>{
  if(!confirm('Close other Qwen tabs first. Remove Qwen files for this browser?'))return;
  stop('Removing…');show([]);edit('');
  try{await removeModel();say('Verified · Qwen caches removed.')}catch{say('Removal could not be verified.')}
 }}>Remove Qwen files</button>}
 <button onClick={()=>modal.current?.close()}>Close Qwen</button>
 </dialog></>;
}
