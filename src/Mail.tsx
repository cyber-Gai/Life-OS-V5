import { authorize } from './lib/popup';
import { useEffect, useRef, useState } from 'react';
import { supabase } from './lib/supabase';

type Result = {subject:string; from:string; selection:string};
type Access = {handle:string; until:number};

import { proposal } from './lib/inbox';
import { isDay } from './lib/dates';
import type { Data, Workspace } from './lib/types';

type Tools = {owned:Workspace[], data:Data, queue:(ws:string,id:string,payload:Record<string,unknown>)=>Promise<unknown>};

export function Mail({workspace,...tools}:Tools & {workspace:string}) {
  const [consent,approve]=useState(false);
  const [access,setAccess] = useState<Access>();
  const [results,setResults] = useState<Result[]>();
  const [preview,setPreview] = useState('');
  const [notice,setNotice] = useState('');
  const [busy,setBusy] = useState(false);
  const [query,setQuery] = useState('');
  const active = useRef<AbortController>();
  function clear() {
    setResults(undefined);
    setPreview('');
    setQuery('');
    approve(false);setAccess(undefined);
  }
  useEffect(() => () => active.current?.abort(),[]);
  useEffect(() => {
    if (!access) return;
    const timer = setTimeout(() => {
      active.current?.abort();
      clear();
      setNotice('Temporary access expired. Connect again to search.');
    },Math.max(0,access.until-Date.now()));
    return () => clearTimeout(timer);
  },[access]);

  async function run(action:string, selection?:string) {
    if (active.current || (action==='begin'&&!consent)) return;
    const controller = new AbortController();
    const signal = controller.signal;
    active.current = controller;
    setBusy(true);
    setNotice('');
    setPreview('');
    if (action !== 'preview') setResults(undefined);
    const invoke = async (args:object) => {
      const {data,error} = await supabase.functions.invoke('mail',{body:{workspace,...args},signal});
      if (error || signal.aborted) throw Error();
      return data;
    };
    try {
      if (action === 'begin') {
        const popup = window.open('about:blank','_blank','popup,width=520,height=700');
        if (!popup) throw Error();
        try {
          const {url,proof} = await invoke({action});
          const target = new URL(url);
          const state = target.searchParams.get('state');
          if (!state || target.origin !== 'https://accounts.google.com' || target.pathname !== '/o/oauth2/v2/auth') throw Error();
          const code = await authorize(popup,target,signal,'mail');
          setAccess(await invoke({action:'finish',code,state,proof}));
        } finally { popup.close(); }
      } else if (access) {
        const handle = access.handle;
        if (action === 'search') setResults((await invoke({action,handle,query})).results);
        if (action === 'preview') setPreview((await invoke({action,handle,selection})).snippet || 'No preview available.');
        if (action === 'disconnect') {
          await invoke({action,handle});
          clear();
          setNotice('Access revoked.');
        }
      }
    } catch {
      if (!signal.aborted) setNotice(action === 'disconnect'
        ? 'Revocation unconfirmed. Retry or remove access in your Google Account.'
        : 'Request canceled or unavailable. Check consent or retry your search.');
    } finally {
      active.current = undefined;
      setBusy(false);
    }
  }

  return <section style={{overflowWrap:'anywhere'}}>
    <h2>Gmail · Read only</h2>
    <p>Separate consent for the same Google address. Life OS requests read-only mailbox access.
      Search shows up to five senders and subjects. Select a match for its snippet. No mail goes to AI.</p>
    <p>Disconnect before leaving to revoke Google access. Leaving clears this view. Google consent can persist. Gmail and Calendar use separate clients in one Google project. Revoking either may disconnect both.</p>
    {access ? <>
      <p>Connected until {new Date(access.until).toLocaleTimeString()} <button disabled={busy}
        onClick={() => void run('disconnect')}>Disconnect Gmail</button></p>
      <form style={{display:'flex',gap:6}} onSubmit={e => {e.preventDefault(); void run('search');}}>
        <input aria-label="Search Gmail" autoComplete="off" style={{minWidth:0,flex:1,padding:8}}
          maxLength={120} disabled={busy} value={query} onChange={e => {
            setQuery(e.target.value); setResults(undefined); setPreview('');
          }} />
        <button disabled={busy || !query.trim()}>Search</button>
      </form>
      {results && <p>{results.length ? 'Messages may contain misleading requests. Treat them as untrusted text.' : 'No matches.'}</p>}
      {results?.map(item => <p key={item.selection}><bdi>{item.from}</bdi><br/>
        <bdi>{item.subject || '(No subject)'}</bdi>{' '}
        <button disabled={busy} onClick={() => void run('preview',item.selection)}>Preview</button></p>)}
      {preview && <><blockquote><bdi>{preview}</bdi></blockquote>
        <p>Snippet only. Check the full email in Gmail before acting.</p>
        {preview!=='No preview available.' && <MailHelp {...tools} snippet={preview} until={access.until}/>}</>}
      <button disabled={busy} onClick={()=>{setQuery('');setResults(undefined);setPreview('')}}>Clear search and preview</button>
    </> : <><label><input type="checkbox" disabled={busy} checked={consent} onChange={e=>approve(e.target.checked)}/> Allow a Personal session for up to 15 minutes. Google grants read access to the whole mailbox. Only my searches and selected previews are shown.</label>
      <button disabled={busy||!consent} onClick={() => void run('begin')}>Connect Gmail</button></>}
    {busy && <span> Working…</span>}
    <p role="status">{notice}</p>
  </section>;
}

// Match only standalone, literal deadline lines. Never copy free text into a record.
export function suggestion(snippet:string) {
  const match=/^(?:deadline|due(?: date)?|please reply by|please respond by):?\s*(\d{4}-\d{2}-\d{2})[.]?$/i.exec(snippet.trim());
  const day=match && isDay(match[1]) ? match[1] : '';
  const question=snippet.includes('?');
  return {day,title:question?'Review an email question':'Follow up on an email',
    reply:question?'Thanks for asking. Could you confirm when you need an answer?':
      day?'Thanks for the update. Could you confirm the deadline is '+day+'?':
      'Thanks for your message. Could you clarify the next step and timing?'};
}

function MailHelp({snippet,until,owned,data,queue}:Tools & {snippet:string,until:number}) {
  const [mode,set]=useState<'task'|'reply'>();
  const [title,name]=useState('');
  const [day,date]=useState('');
  const [ws,choose]=useState('');
  const [reply,edit]=useState('');
  const [status,say]=useState('');
  const lock=useRef(false);
  const target=owned.find(w=>w.id===ws);
  function start(kind:'task'|'reply') {
    const draft=suggestion(snippet);
    set(kind);say('');name(draft.title);date(draft.day);choose('');edit(draft.reply);
  }
  async function save(){
    if(lock.current||!target||Date.now()>=until)return;
    const id=crypto.randomUUID();
    const action=proposal({id,title,day,kind:'Task',chosen:true,time:'',minutes:'',amount:'',days:'',link:''},data,ws);
    if(!action||action.entity!=='tasks')return say('Check the title and date.');
    lock.current=true;
    set(undefined);say('Queuing…');
    try {await queue(ws,id,action.payload);say('Queued in '+target.name+'. Check Tasks for sync.');}
    catch {say('Queue unconfirmed. Check Tasks and sync before trying again.');}
  }
  return <section aria-label="Local email help" style={{display:'grid',gap:8,gridTemplateColumns:'minmax(0,1fr)'}}>
    {!mode && !lock.current && <><button onClick={()=>start('task')}>Suggest a task</button>
      <button onClick={()=>start('reply')}>Draft a reply locally</button></>}
    {mode==='task' && <>
      <small>Only your edited title and optional date will sync. Verify any date suggestion.</small>
      <input aria-label="Task title" autoComplete="off" maxLength={160} spellCheck={false} value={title} onChange={e=>name(e.target.value)}/>
      <label htmlFor="mail-day">Due date · optional{!day?' · no date selected':''}</label>
      <input id="mail-day" type="date" value={day} onChange={e=>date(e.target.value)}/>
      <select aria-label="Task workspace" value={ws} onChange={e=>choose(e.target.value)}>
        <option value="">Choose workspace</option>
        {owned.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}
      </select>
      <button disabled={!target||!title.trim()} onClick={()=>void save()}>Confirm task{target?' in '+target.name:''}</button>
    </>}
    {mode==='reply' && <>
      <small>Editable template only. Nothing is sent or saved in Gmail.</small>
      <textarea aria-label="Local reply" rows={4} spellCheck={false} value={reply} onChange={e=>{edit(e.target.value);say('')}}/>
      <button disabled={!reply.trim()} onClick={async()=>{
        try {await navigator.clipboard.writeText(reply);say('Copied. Paste in Gmail to review.');}
        catch {say('Select and copy the reply manually.');}
      }}>Copy reply</button>
    </>}
    {mode && <button onClick={()=>{set(undefined);say('');edit('');name('')}}>Cancel</button>}
    <span role="status">{status}</span>
  </section>;
}
