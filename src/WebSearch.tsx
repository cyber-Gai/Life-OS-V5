import { useEffect, useRef, useState } from 'react';
import { supabase } from './lib/supabase';

type Source={url:string;title:string;snippet:string};

export function WebSearch({workspace}:{workspace:string}) {
  const [query,setQuery]=useState('');
  const [results,setResults]=useState<Source[]>();
  const [status,setStatus]=useState('');
  const [pending,setPending]=useState(false);
  const active=useRef<AbortController>();
  useEffect(()=>()=>active.current?.abort(),[]);
  async function search(){
    if (!query.trim() || active.current) return;
    const controller=new AbortController();
    active.current=controller;
    setPending(true);
    setResults(undefined);
    setStatus('');
    try {
      const {data,error}=await supabase.functions.invoke('search',{
        body:{workspace,query:query.trim(),rid:crypto.randomUUID()},signal:controller.signal,
      });
      if (error) throw Error();
      if (!controller.signal.aborted) setResults(data.results.filter((r:Source)=>{
        const url=new URL(r.url);
        return url.protocol==='https:' && !url.username && !url.password;
      }));
    } catch {
      if (!controller.signal.aborted) setStatus('Search unavailable or over budget.');
    } finally {
      active.current=undefined;
      setPending(false);
    }
  }
  return <details style={{margin:'12px 0'}}>
    <summary>Web search</summary>
    <p>Send only this query to Brave Search. Each search counts toward the shared daily budget. Results are untrusted. Check the domain before opening a link.</p>
    <form style={{display:'flex',gap:6}} onSubmit={e=>{e.preventDefault();void search();}}>
      <input aria-label="Web query" style={{minWidth:0,flex:1,padding:8}} value={query} maxLength={160}
        autoComplete="off" disabled={pending} onChange={e=>{setQuery(e.target.value);setResults(undefined);}} />
      <button disabled={!query.trim() || pending}>Search web</button>
    </form>
    {pending && <button onClick={()=>{active.current?.abort();setStatus('Canceled. A sent request may still count.');}}>Stop search</button>}
    <p aria-live="polite">{status || (results?.length===0 ? 'No results.' : '')}</p>
    {results?.map(r=><article key={r.url}>
      <small>{new URL(r.url).hostname}</small><br/>
      <a href={r.url} target="_blank" rel="noopener noreferrer"><bdi>{r.title}</bdi></a>
      <p><bdi>{r.snippet}</bdi></p>
    </article>)}
  </details>;
}
