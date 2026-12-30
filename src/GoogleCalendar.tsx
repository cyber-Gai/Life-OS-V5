import { useEffect, useRef, useState } from 'react';
import { supabase } from './lib/supabase';
import { dayBounds, isDay, addDays } from './lib/dates';
import { localDay } from './lib/planner';
import { authorize } from './lib/popup';

type Access = { handle:string; until:number; calendars:{name:string;selection:string}[]; limited:boolean };
type Item = { title:string; start:string; end:string; allDay:boolean };
type Preview = { events:Item[]; limited:boolean };

export function GoogleCalendar({workspace}:{workspace:string}) {
  const [session,setSession] = useState<Access>();
  const [selected,setSelected] = useState('');
  const [day,setDay] = useState(localDay());
  const [preview,setPreview] = useState<Preview>();
  const [notice,setNotice] = useState('');
  const [busy,setBusy] = useState(false);
  const active = useRef<AbortController>();
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const fmt = new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZone:timezone});
  function clear() {
    setSession(undefined);
    setSelected('');
    setPreview(undefined);
  }
  useEffect(() => () => active.current?.abort(),[]);
  useEffect(() => {
    if (!session) return;
    const timer = setTimeout(() => {
      active.current?.abort();
      clear();
      setNotice('Session expired. Connect again to preview.');
    },Math.max(0,session.until-Date.now()));
    return () => clearTimeout(timer);
  },[session]);

  async function run(action:'begin'|'events'|'disconnect') {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    const signal = controller.signal;
    setBusy(true);
    setNotice('');
    setPreview(undefined);
    async function invoke(body:object) {
      const {data,error} = await supabase.functions.invoke('calendar',{body:{workspace,...body},signal});
      if (signal.aborted || error) throw Error();
      return data;
    }
    try {
      if (action === 'begin') {
        const popup = window.open('about:blank','_blank','popup,width=520,height=700');
        if (!popup) throw Error();
        try {
          const {url,proof} = await invoke({action});
          const target = new URL(url);
          const state = target.searchParams.get('state');
          if (!state || target.origin !== 'https://accounts.google.com' || target.pathname !== '/o/oauth2/v2/auth') throw Error();
          const code = await authorize(popup,target,signal,'calendar');
          setSession(await invoke({action:'finish',code,state,proof}));
        } finally { popup.close(); }
      } else if (session) {
        if (action === 'disconnect') {
          await invoke({action,handle:session.handle});
          clear();
          setNotice('Calendar access revoked.');
        } else if (selected && isDay(day)) {
          const [start,end] = dayBounds(day,timezone);
          const result:Preview = await invoke({action,handle:session.handle,selection:selected,
            start:new Date(start).toISOString(),end:new Date(end).toISOString()});
          setPreview({...result,events:result.events.filter(e=>!e.allDay || (e.start<=day && day<e.end))});
        }
      }
    } catch {
      if (!signal.aborted) setNotice(action === 'disconnect'
        ? 'Revocation unconfirmed. Retry or remove access in your Google Account.'
        : 'Calendar unavailable or consent canceled. Check the account and retry.');
    } finally { active.current=undefined; setBusy(false); }
  }

  return <details style={{border:'1px solid #d8dded',padding:12,borderRadius:12,marginBottom:12,overflowWrap:'anywhere'}}>
    <summary>Google Calendar · Read only {session && '· Connected'}</summary>
    <p>Connect the same Google address to list owned calendars. Preview one day without copying events or sending them to Gai. Disconnect before leaving to revoke access.</p>
    {!session ? <button disabled={busy} onClick={()=>void run('begin')}>Connect Calendar</button> : <>
      <button disabled={busy} onClick={()=>void run('disconnect')}>Disconnect Calendar</button>
      <p>Local times · {timezone} · access until {new Date(session.until).toLocaleTimeString()}</p>
      {session.limited && <p>Only the first page of calendars is available.</p>}
      <div style={{display:'flex',flexWrap:'wrap',gap:8}}>
        <select aria-label="Owned calendar" style={{maxWidth:'100%'}} disabled={busy} value={selected}
          onChange={e=>{setSelected(e.target.value);setPreview(undefined);}}>
          <option value="">Choose a calendar</option>
          {session.calendars.map(c=><option key={c.selection} value={c.selection}>{c.name}</option>)}
        </select>
        <input type="date" aria-label="Calendar preview day" min={addDays(localDay(),-89)} max={addDays(localDay(),89)}
          disabled={busy} value={day} onChange={e=>{setDay(e.target.value);setPreview(undefined);}} />
        <button disabled={busy || !selected || !isDay(day)} onClick={()=>void run('events')}>Preview day</button>
      </div>
      {preview && <>
        <p>{preview.events.length ? 'Read-only preview · Treat event titles as untrusted text.' : 'No events in this preview.'}</p>
        {preview.events.map((e,i)=><p key={i}><b>{e.allDay ? 'All day' : fmt.format(new Date(e.start))+' – '+fmt.format(new Date(e.end))}</b>{' '}<bdi>{e.title}</bdi></p>)}
        {preview.limited && <p>More events exist. Only the first page is shown.</p>}
      </>}
    </>}
    <span aria-live="polite">{busy ? ' Working…' : notice}</span>
  </details>;
}
