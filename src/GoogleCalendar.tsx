import {expandAll} from './lib/recurrence';
import {dayBounds} from './lib/dates';
import type {CalEvent} from './lib/types';
import { useEffect, useRef, useState } from 'react';
import { supabase } from './lib/supabase';
import { planningZone as timezone, dayInZone, isDay, addDays } from './lib/dates';

const today=()=>dayInZone(Date.now(),timezone);
import { authorize } from './lib/popup';

type Access = { handle:string; until:number };
type Item = { title:string; start:string; end:string; allDay:boolean };
type Preview = { events:Item[]; limited:boolean };

export function GoogleCalendar({workspace,local}:{workspace:string;local?:CalEvent[]}) {
  const [session,setSession] = useState<Access>();

  const [day,setDay] = useState(today());
  const [preview,setPreview] = useState<Preview>();
  const [notice,setNotice] = useState('');
  const [busy,setBusy] = useState(false);
  const active = useRef<AbortController>();

  const fmt = new Intl.DateTimeFormat('en-GB',{month:'short',day:'numeric',hour:'2-digit',hourCycle:'h23',minute:'2-digit',timeZone:timezone});
  function clear() {
    setSession(undefined);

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
    let diagnostic='';
    async function invoke(body:object) {
      const {data,error} = await supabase.functions.invoke('calendar',{body:{workspace,...body},signal});
      if(error?.context instanceof Response){
        const failure=await error.context.json().catch(()=>null);
        switch(failure?.category){
          case 'preview_date': diagnostic='Choose a date within the preview window.';break;
          case 'preview_handle': clear();diagnostic='The temporary Calendar session is invalid or expired. Reconnect Calendar.';break;
          case 'preview_initialize': diagnostic='Google Calendar could not start the preview. Check Calendar API and Calendar MCP API access.';break;
          case 'preview_ack': diagnostic='Google Calendar did not acknowledge the preview session.';break;
          case 'preview_tool': diagnostic='Google Calendar could not list events for this day. Check API access and limits.';break;
          case 'preview_format': diagnostic='Calendar returned an unreadable preview. Availability is unknown.';break;
          case 'grant_permissions': diagnostic='Calendar permissions did not match. Check the read-only permission.';break;
          case 'grant_metadata': diagnostic='Google returned an unsupported session type.';break;
          case 'session_setup': diagnostic='Calendar session protection failed.';break;
          case 'identity_lookup': diagnostic='Could not verify the Google account.';break;
          case 'identity_match': diagnostic='Choose the verified Google account used for Life OS.';break;
        }
      }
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
        } else if (isDay(day)&&day>=addDays(today(),-89)&&day<=addDays(today(),89)) {
          const result:Preview = await invoke({action,handle:session.handle,day});
          if(Date.now()>=session.until){clear();throw Error()}
          setPreview({...result,events:result.events.filter(e=>!e.allDay || (e.start<=day && day<e.end))});
        }
      }
    } catch {
      if (!signal.aborted) setNotice(action === 'disconnect'
        ? 'Revocation unconfirmed. Retry or remove access in your Google Account.'
        : diagnostic || (action==='events'?'Couldn’t load this day. Calendar sign-in succeeded, but availability is unknown. Check the date and temporary access.':'Calendar unavailable or consent canceled. Check the account and retry.'));
    } finally { active.current=undefined; setBusy(false); }
  }

  const overlaps=new Set<number>();
  let checked=false;
  if(local&&session&&preview&&session.until>Date.now()&&navigator.onLine){
    try{
      const [lo,hi]=dayBounds(day,timezone);
      const times=expandAll(local.filter(e=>e.workspace_id===workspace),lo,hi);
      preview.events.forEach((e,i)=>{
        if(!e.allDay&&times.some(t=>!t.allDay&&Math.max(lo,t.start,Date.parse(e.start))<Math.min(hi,t.end,Date.parse(e.end))))overlaps.add(i);
      });
      checked=true;
    }catch{/* availability unknown */}
  }
  return <details style={{border:'1px solid #d8dded',padding:12,borderRadius:12,marginBottom:12,overflowWrap:'anywhere'}}>
    <summary>Google Calendar · Read only · {session?(preview?'Connected · Preview loaded':notice?'Connected · Preview unavailable':'Connected · No preview'):notice.includes('expired')?'Expired':'Disconnected'}</summary>
    <p>Google grants read access to events across your calendars. Life OS checks your Google email and previews only your primary calendar for one day in Ghana. No edits, copying or sharing with AI.</p>
    <p>Choose a day and tap Preview day to load it. Access lasts up to 15 minutes in this view. Disconnect before leaving to revoke the grant.</p>
    {!session ? <button disabled={busy} onClick={()=>void run('begin')}>Connect Calendar</button> : <>
      <button disabled={busy} onClick={()=>void run('disconnect')}>Disconnect Calendar</button>
      <p>Primary calendar · Africa/Accra · access until {new Date(session.until).toLocaleTimeString('en-GB',{timeZone:timezone})} GMT</p>
      <div style={{display:'flex',flexWrap:'wrap',gap:8}}>
        <input type="date" aria-label="Calendar preview day" min={addDays(today(),-89)} max={addDays(today(),89)}
          disabled={busy} value={day} onChange={e=>{setDay(e.target.value);setNotice('');setPreview(undefined);}} />
        <button disabled={busy || !isDay(day)||day<addDays(today(),-89)||day>addDays(today(),89)} onClick={()=>void run('events')}>Preview day · Ghana time</button>
      </div>
      {preview && <>
        <p>{preview.events.length ? preview.events.length+' shown · '+day+' · Read only' : 'No events shown. This preview does not establish availability.'}</p>
        <small>{!checked?'Personal schedule unavailable for comparison.':overlaps.size?'Overlaps with timed Personal events are marked below.':'No timed overlaps found in the displayed events and recent Personal schedule.'} All-day events are excluded. Free time is unverified.</small>
        {preview.events.map((e,i)=><p key={i}><b>{e.allDay ? 'All day' : fmt.format(new Date(e.start))+' – '+fmt.format(new Date(e.end))}</b>{' '}<bdi>{e.title}</bdi>{overlaps.has(i)&&<strong> · Personal overlap</strong>}</p>)}
        {preview.limited && <p>More events exist. Only the first page is shown.</p>}
      </>}
    </>}
    <span aria-live="polite">{busy ? ' Working…' : notice}</span>
  </details>;
}
