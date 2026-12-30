import { useEffect, useRef, useState } from 'react';
import { supabase } from './lib/supabase';

type Result = {subject:string; from:string; selection:string};
type Access = {handle:string; until:number};

function authorize(popup:Window, url:URL, signal:AbortSignal) {
  return new Promise<string>((resolve,reject) => {
    const finish = (code?:string) => {
      window.removeEventListener('message',receive);
      signal.removeEventListener('abort',cancel);
      clearInterval(timer);
      popup.close();
      if (code) resolve(code);
      else reject(Error());
    };
    const cancel = () => finish();
    const receive = (e:MessageEvent) => {
      if (e.origin !== location.origin || e.source !== popup || e.data?.type !== 'life-mail') return;
      if (e.data.state !== url.searchParams.get('state')) return cancel();
      finish(e.data.code);
    };
    const deadline = Date.now()+300000;
    const timer = setInterval(() => { if (popup.closed || Date.now()>deadline) cancel(); },500);
    window.addEventListener('message',receive);
    signal.addEventListener('abort',cancel);
    popup.location.href = url.href;
  });
}

export function Mail({workspace}:{workspace:string}) {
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
    setAccess(undefined);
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
    if (active.current) return;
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
          const code = await authorize(popup,target,signal);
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
      Search shows up to five senders and subjects. Select a match for its snippet. Nothing goes to Gai.</p>
    <p>Disconnect before leaving to revoke Google access. Leaving clears this view. Google consent can persist.</p>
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
      {preview && <blockquote><bdi>{preview}</bdi></blockquote>}
    </> : <button disabled={busy} onClick={() => void run('begin')}>Connect Gmail</button>}
    {busy && <span> Working…</span>}
    <p role="status">{notice}</p>
  </section>;
}
