import { Owl } from './marks';
import type { Preference } from './lib/planner';
import './gai.css';
import { WebSearch } from './WebSearch';
import { Memory } from './Memory';
import { Planner, TaskPreview } from './Planner';
import { useEffect, useState, useRef } from 'react';
import { reply, type Reply } from './lib/gai';
import type { KV } from './lib/kv';
import type { Data, Workspace } from './lib/types';
import type { Actions } from './views';

import { supabase } from './lib/supabase';

const available = import.meta.env.VITE_GAI_ENABLED === 'true';
type Turn = { question: string; answer: string };

export function Gai({ workspace, data, create, kv, children }: {
  children?:React.ReactNode;
  workspace: Workspace; data: Data; create: Actions['create']; kv: KV;
}) {
  const key = 'gai:v1:' + workspace.id;
  const [history, setHistory] = useState<Turn[]>([]);
  const editor = useRef<HTMLInputElement>(null);
  const [input, setInput] = useState('');
  const [response, setResponse] = useState<Reply>();
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [warning, setWarning] = useState('');

  const [remember, setRemember] = useState(false);
  const [local,choose] = useState<Preference>();
  const confirming = useRef(false);
  const [memory, selectMemory] = useState<string>();
  const [sol,setSol]=useState(false);
  const [remote, setRemote] = useState(false);
  const [pending, setPending] = useState(false);
  const active = useRef<AbortController>();

  useEffect(() => () => active.current?.abort(), []);

  async function ask() {
    if (!input.trim() || busy || pending || response?.draft) return;
    const controller = new AbortController();
    active.current = controller;
    setResponse(undefined);
    setPending(true);
    try {
      let result: Reply;
      if (remote && available) {
        const { data: answer, error } = await supabase.functions.invoke('gai', {
          body: { workspace: workspace.id, message: input, rid: crypto.randomUUID(), ...(sol?{sol:true}:{}), ...(memory ? {memory} : {}) },
          signal: controller.signal,
        });
        if (error || typeof answer?.text !== 'string') throw Error();
        const draft = answer.draft;
        if (draft && (!['tasks','goals'].includes(draft.entity) || typeof draft.title !== 'string'
            || !draft.title.trim() || draft.title.length > 160)) throw Error();
        result = { text: answer.text, draft };
      } else result = reply(input, data, workspace.id);
      if (controller.signal.aborted) return;
      setResponse(result);
      if (remember && ready) await store([...history, { question: input, answer: result.text }].slice(-20));
      setInput('');
    } catch {
      if (!controller.signal.aborted) setResponse({ text: 'AI unavailable. Try local commands.' });
    } finally {
      if (active.current === controller) {
        active.current = undefined;
        setPending(false);
        setSol(false); setRemote(false);
        selectMemory(undefined);
      }
    }
  }

  useEffect(() => {
    let current = true;
    kv.get<Turn[]>(key).then(saved => {
      if (current) { setHistory(saved ?? []); setReady(true); }
    }).catch(() => { if (current) setWarning('Local history unavailable. Reopen Gai to retry.'); });
    return () => { current = false; };
  }, [key, kv]);

  async function store(turns: Turn[]) {
    setBusy(true);
    try {
      if (turns.length) await kv.set(key, turns);
      else await kv.del(key);
      setHistory(turns);
      setWarning('');
    } catch { setWarning('Could not change local history.'); }
    finally { setBusy(false); }
  }

  async function confirmDraft(payload?: Record<string,unknown>) {
    const draft = response?.draft;
    if (!draft || busy || confirming.current) return;
    confirming.current = true;
    setBusy(true);
    setResponse(undefined);
    try {
      await create(draft.entity, payload ?? { title: draft.title });
      setResponse({ text: 'Queued for sync. Check the sync status above.' });
    } catch { setResponse({ text: 'Could not queue this item. Check the workspace before retrying.' }); }
    finally { confirming.current=false; setBusy(false); }
  }

  return <section className="gai">
    <header className="gaiIntro"><Owl/><div><h1>Gai</h1><strong>{remote ? 'AI request' : 'Local planner · No AI connection'}</strong></div></header>
    {children}
    <h3>Ask Gai</h3>
    <p>{remote ? 'The model receives your message and only the saved note you explicitly select below.'
      : 'Try “what’s open?”, “add task Buy milk tomorrow” or “create goal Run 5 km”.'}</p>
    {available && <label><input type="checkbox" disabled={pending || busy || !!response?.draft}
      checked={remote} onChange={e => { setSol(false); choose(undefined); selectMemory(undefined); setRemote(e.target.checked); }} /> Use AI for the next message only</label>}
    {available&&remote&&<p><label><input type="checkbox" disabled={pending} checked={sol} onChange={e=>setSol(e.target.checked)}/> Use GPT-6.2 Sol once instead of GPT-6 Luna</label></p>}
    <form style={{ display: 'flex', gap: 8 }} onSubmit={event => {
      event.preventDefault();
      void ask();
    }}>
      <input ref={editor} aria-label="Message Gai" placeholder="Add task … or ask for a summary" maxLength={200} disabled={pending || busy || !!response?.draft}
        style={{ flex: 1, minWidth: 0, padding: 10 }} value={input} onChange={e => setInput(e.target.value)} />
      <button disabled={pending || busy || !input.trim() || !!response?.draft}>{remote ? 'Send to AI' : 'Ask'}</button>
      {pending && <button type="button" onClick={() => {
        active.current?.abort();
        active.current = undefined;
        setPending(false);
        setSol(false); setRemote(false);
        selectMemory(undefined);
        setResponse({ text: 'Canceled. A request already sent may count toward the limit.' });
      }}>Stop</button>}
    </form>
    {!remote && !response?.draft && <div className="prompts">
      {['Summary','Add task','Create goal'].map(label=><button key={label} disabled={pending || busy}
        onClick={()=>{setInput(label+(label==='Summary'?'':' ')); editor.current?.focus()}}>
        {label}</button>)}
    </div>}
    <div role="status" style={{ whiteSpace: 'pre-wrap', background: '#e1efe6', borderRadius: 10, marginTop: 12 }}>
      {response && <div style={{ padding: 14 }}>{response.draft?.entity === 'tasks' ? 'Review task' : response.text}
        {response.draft && <>
          <p>In {workspace.name} · <b>{response.draft.title}</b></p>
          {response.draft.entity === 'tasks'
            ? <TaskPreview data={data} workspace={workspace.id} title={response.draft.title} submit={confirmDraft} disabled={busy} />
            : <form className="add" onSubmit={e=>{
                e.preventDefault();
                const title = String(new FormData(e.currentTarget).get('title')).trim();
                if(title) void confirmDraft({title});
              }}>
                <input name="title" aria-label="Goal title" required maxLength={160} defaultValue={response.draft.title}/>
                <button disabled={busy}>Confirm creation</button>
              </form>}{' '}
          <button disabled={busy} onClick={() => setResponse(undefined)}>Cancel</button>
        </>}
      </div>}
    </div>
    {(import.meta.env.VITE_GAI_MEMORY === 'true' || (import.meta.env.PROD && import.meta.env.VITE_GAI_MEMORY === undefined)) &&
      <Memory local={local} choose={choose} workspace={workspace.id} remote={remote} selected={memory} select={selectMemory} pending={pending} />}
    <Planner local={local} data={data} workspace={workspace.id} />
    {import.meta.env.VITE_SEARCH_ENABLED === "true" && <WebSearch workspace={workspace.id} />}
    <p><label><input type="checkbox" disabled={!ready || pending || busy}
      checked={remember} onChange={e => setRemember(e.target.checked)} /> Save requests and replies on this device while Gai is open</label></p>
    <p>Save up to 20 exchanges per workspace, including canceled previews. Reuse copies a request for editing.</p>
    {warning && <p role="alert">{warning}</p>}
    <details>
      <summary>Request history ({history.length})</summary>
      <button disabled={!ready || pending || busy || !history.length} onClick={() => { setResponse(undefined); void store([]); }}>Clear history</button>
      {[...history].reverse().map((turn, i) => <p key={i}><b>{turn.question}</b><br/>{turn.answer}<br/>
        <button disabled={pending || busy || !!response?.draft} onClick={() => setInput(turn.question)}>Reuse</button>{' '}
        <button disabled={pending || busy} onClick={() => void store(history.filter((_, j) => j !== history.length - i - 1))}>Forget</button>
      </p>)}
    </details>
  </section>;
}
