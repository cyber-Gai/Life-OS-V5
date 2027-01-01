import type {SelectedNote} from './AiReview';
import {reviewNote,type Request} from './lib/memoryTalk';
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from './lib/supabase';

import { preference, type Preference } from './lib/planner';

type Note = { revision: string; note: string | null };
export function Memory({ request,name,close,workspace, remote, selected, select, pending, local, choose }: {
  request?:Request;name:string;close:()=>void;
  local?:Preference; choose:(value?:Preference)=>void; workspace: string; remote: boolean; selected?: SelectedNote; select: (note?: SelectedNote) => void; pending: boolean;
}) {
  const [opened,setOpened] = useState(false);
  const [saved, setSaved] = useState<Note>();
  const [draft, setDraft] = useState('');
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState('');
  const [reviewed,bind]=useState<Request>();
  const [proposal,edit]=useState('');
  const [blocked,block]=useState(false);
  const [submitted,submit]=useState(false);
  const reviewing=useRef(false);
  const sequence = useRef(0);

  const load = useCallback(async () => {
    const ticket = ++sequence.current;
    select(undefined);
    choose(undefined);
    setReady(false);
    setSaved(undefined);
    setDraft('');
    setStatus('Loading…');
    if (!navigator.onLine) { setStatus('Offline. Reconnect to review memory.'); return; }
    const { data, error } = await supabase.from('gai_memory').select('revision,note')
      .eq('workspace_id',workspace).maybeSingle();
    if (ticket !== sequence.current) return;
    if (error) { setStatus('Memory unavailable. Refresh to retry.'); return; }
    setSaved(data ?? undefined);
    setDraft(data?.note ?? '');
    setStatus('');
    setReady(true);
  }, [workspace,select,choose]);

  useEffect(() => {
    if (!opened) return;
    void load();
    window.addEventListener('online',load);
    window.addEventListener('offline',load);
    return () => {
      ++sequence.current;
      window.removeEventListener('online',load);
      window.removeEventListener('offline',load);
    };
  }, [load,opened]);

  useEffect(()=>{
    if(!request)return;
    bind(request);submit(false);
    edit(request.kind==='add'?request.note:'');
    const dirty=draft!==(saved?.note??'');
    block(dirty);
    if(!dirty){
      if(opened)void load();else setOpened(true);
    }
    // Only the explicit request starts a review. Reloads never rebase a draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[request]);
  useEffect(()=>{
    if(!request)return;
    const interrupt=()=>block(true);
    window.addEventListener('offline',interrupt);
    return ()=>window.removeEventListener('offline',interrupt);
  },[request]);

  async function save(content: string | null) {
    if (!ready || !navigator.onLine || pending) return;
    const ticket = ++sequence.current;
    setReady(false);
    select(undefined);
    choose(undefined);
    setStatus('Saving…');
    const { error } = await supabase.rpc('save_gai_memory', {
      ws:workspace, expected:saved?.revision ?? null, content,
    });
    if (ticket !== sequence.current) return;
    if (error?.message.includes('reload memory')) { setStatus('Memory changed on another device. Refresh before editing again.'); return; }
    if (error) { setStatus('Save unconfirmed. Refresh to check the latest version.'); return; }
    await load();
    if(sequence.current===ticket+1) setStatus(previous=>previous || (content===null?'Memory deleted.':'Memory saved.'));
  }

  if(request){
    const preview=reviewNote(request,saved?.note??null);
    async function commit(value:string|null){
      if(reviewing.current||submitted||!navigator.onLine||!ready||pending)return;
      reviewing.current=true;submit(true);
      try{await save(value)}finally{reviewing.current=false}
    }
    return <section className="memory" aria-label="Private memory review">
      <strong>Private memory · {name}</strong>
      {blocked?<p>Review paused. Check your connection and any unfinished edits in Memory before asking again.</p>:
        reviewed===request&&ready&&<>
          {!submitted&&<p>{preview.text}</p>}
          {saved?.note&&<blockquote style={{overflowWrap:'anywhere',whiteSpace:'pre-wrap'}}>{saved.note}</blockquote>}
          {!submitted&&preview.add&&<>
            <label>Time preference <input maxLength={100} value={proposal} onChange={e=>edit(e.target.value)} /></label>
            {!preference(proposal)&&<p>Try “I study best in mornings” or “Prefer evenings”.</p>}
            <button disabled={pending||!preference(proposal)} onClick={()=>void commit(proposal.trim())}>Confirm save across devices</button>
          </>}
          {!submitted&&preview.remove&&<button disabled={pending} onClick={()=>void commit(null)}>Confirm removal across devices</button>}
        </>}
      <p aria-live="polite">{status}</p>
      <button disabled={submitted&&!ready&&status==='Saving…'} onClick={close}>{submitted||request.kind==='show'?'Close review':'Cancel review'}</button>
    </section>
  }
  const period = ready && saved?.note && saved.note===draft ? preference(saved.note) : undefined;
  return <>
    <details className="memory" onToggle={e=>{if(e.currentTarget.open) setOpened(true)}}>
      <summary>Saved memory · across devices</summary>
      <p>One private note for this workspace. Changes require a connection. Refresh or reconnect discards unsaved edits. To choose a local focus time, save just “Mornings”, “Afternoons” or “Evenings”. Other notes stay available for reference.</p>
      <textarea aria-label="Memory note" rows={3} maxLength={300} disabled={!ready || pending}
        value={draft} onChange={e => { choose(undefined); select(undefined); setDraft(e.target.value); }} />
      <div>
        <button disabled={!ready || pending || !draft.trim() || draft.trim() === saved?.note}
          onClick={() => void save(draft.trim())}>Save memory</button>{' '}
        <button disabled={!ready || pending || !saved?.note}
          onClick={() => { if (confirm('Delete this memory across devices?')) void save(null); }}>Delete memory</button>{' '}
        <button disabled={pending} onClick={() => void load()}>Refresh memory</button>
      </div>
      <p aria-live="polite">{status}</p>
    </details>
    {!remote && period && <p><label><input type="checkbox" checked={local===period}
      onChange={e=>choose(e.target.checked?period:undefined)}/> Use my {period} preference for this local plan</label></p>}
    {remote && ready && saved?.note && draft === saved.note &&
      <p><label><input type="checkbox" disabled={pending} checked={selected?.revision === saved.revision}
        onChange={e => select(e.target.checked && saved.note ? {revision:saved.revision,note:saved.note} : undefined)} />
        Share this saved note with the model once · <b>{saved.note}</b></label></p>}
  </>;
}
