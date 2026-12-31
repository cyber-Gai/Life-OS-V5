import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from './lib/supabase';

import { preference, type Preference } from './lib/planner';

type Note = { revision: string; note: string | null };
export function Memory({ workspace, remote, selected, select, pending, local, choose }: {
  local?:Preference; choose:(value?:Preference)=>void; workspace: string; remote: boolean; selected?: string; select: (revision?: string) => void; pending: boolean;
}) {
  const [opened,setOpened] = useState(false);
  const [saved, setSaved] = useState<Note>();
  const [draft, setDraft] = useState('');
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState('');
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
      <p><label><input type="checkbox" disabled={pending} checked={selected === saved.revision}
        onChange={e => select(e.target.checked ? saved.revision : undefined)} />
        Share this saved note with the model once · <b>{saved.note}</b></label></p>}
  </>;
}
