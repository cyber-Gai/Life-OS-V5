import {useEffect,useRef,useState} from 'react';
import {supabase} from './lib/supabase';
import type {Item} from './lib/inbox';
import type {Workspace} from './lib/types';

const table='private_thoughts';
const fields='id,actor,workspace_id,revision,created_at,kind,body';
type Entry={id:string;actor:string;workspace_id:string;revision:string;created_at:string;kind:'Thought'|'Idea';body:string};
export async function saveThought(item:Item,actor:string,workspace_id:string){
  if(!navigator.onLine||!['Thought','Idea'].includes(item.kind)||!item.title.trim())return false;
  const row={id:item.id,actor,workspace_id,kind:item.kind,body:item.title.trim()};
  const {data,error}=await supabase.from(table).insert(row).select('id').single();
  if(!error)return data?.id===row.id;
  // A response may have been lost. Never update an existing entry on retry.
  if(error.code!=='23505')return false;
  const {data:prior}=await supabase.from(table).select('kind,body').eq('actor',actor)
    .eq('workspace_id',workspace_id).eq('id',item.id).maybeSingle();
  return prior?.kind===row.kind&&prior?.body===row.body;
}

export function Thoughts({uid,space}:{uid:string;space:Workspace}){
  const [open,show]=useState(false);
  const [rows,set]=useState<Entry[]>([]);
  const [more,hasMore]=useState(false);
  const [busy,wait]=useState(false);
  const [status,say]=useState('');
  const [editing,edit]=useState<Entry>();
  const lock=useRef(false);
  const page=20;
  function mine(e:Entry){return e.actor===uid&&e.workspace_id===space.id}
  async function fetchPage(start=0){
    const {data,error}=await supabase.from(table).select(fields).eq('workspace_id',space.id).eq('actor',uid)
      .order('created_at',{ascending:false}).order('id',{ascending:false}).range(start,start+page);
    if(error||!data?.every(mine))throw Error();
    const first=data.slice(0,page) as Entry[];
    set(old=>start?[...old,...first.filter(e=>!old.some(o=>o.id===e.id))]:first);
    hasMore(data.length>page);
    say(!data.length&&!start?'No saved thoughts or ideas here yet.':'');
  }
  async function run(action:()=>Promise<void>,failure:string){
    if(lock.current)return;
    lock.current=true;wait(true);say('');
    try{await action()}catch{say(failure)}finally{lock.current=false;wait(false)}
  }
  function load(start=0){void run(()=>fetchPage(start),'Could not refresh. Reconnect and reload before making changes.')}
  useEffect(()=>{if(open)load()},[open]);
  function change(entry:Entry,remove=false){
    if(!mine(entry)||!navigator.onLine){say('Reconnect to make changes.');return}
    if(remove&&!confirm('Delete this '+entry.kind.toLowerCase()+' from '+space.name+' on all devices?'))return;
    void run(async()=>{
      const action=remove?supabase.from(table).delete():supabase.from(table).update({body:entry.body.trim()});
      const {data,error}=await action.eq('actor',uid).eq('workspace_id',space.id).eq('id',entry.id)
        .eq('revision',entry.revision).select(fields).maybeSingle();
      if(error||!data||!mine(data))throw Error();
      edit(undefined);
      set(old=>remove?old.filter(e=>e.id!==entry.id):old.map(e=>e.id===entry.id?data:e));
      say(remove?'Deleted.':'Changes saved.');
    },'Change unconfirmed. This entry may have changed elsewhere. Keep a copy of your edit, cancel and reload.');
  }
  return <section className="thoughts">
    <button aria-expanded={open} disabled={busy||!!editing} onClick={()=>show(!open)}>Thoughts &amp; Ideas {open?'−':'+'}</button>
    {open&&<>
      <p>Private to you in {space.name}. Save new entries from Gai → Actions.</p>
      <button disabled={busy||!!editing} onClick={()=>load()}>Reload entries</button>
      <p role="status">{busy?'Checking…':status}</p>
      {rows.map(e=><article key={e.id}>
        <small>{e.kind} · {new Date(e.created_at).toLocaleDateString('en-GB',{timeZone:'Africa/Accra',dateStyle:'medium'})}</small>
        {editing?.id===e.id?<>
          <textarea aria-label="Edit entry" rows={4} maxLength={5000} value={editing.body} disabled={busy}
            onChange={ev=>edit({...editing,body:ev.target.value})}/>
          <div><button disabled={busy||!editing.body.trim()} onClick={()=>change(editing)}>Save changes</button>
          <button disabled={busy} onClick={()=>edit(undefined)}>Cancel</button></div>
        </>:<>
          <p>{e.body}</p>
          <div><button disabled={busy||!!editing} onClick={()=>edit(e)}>Edit</button>
          <button className="danger" disabled={busy||!!editing} onClick={()=>change(e,true)}>Delete</button></div>
        </>}
      </article>)}
      {more&&<button disabled={busy||!!editing} onClick={()=>load(rows.length)}>Older entries</button>}
    </>}
  </section>
}
