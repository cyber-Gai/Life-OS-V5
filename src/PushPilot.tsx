import {checkWeek} from './lib/checkWeek';
import type {Data} from './lib/types';
import type {Timed} from './lib/timed';
import {localDay} from './lib/planner';
import type {KV} from './lib/kv';
import {useEffect,useState,useRef} from 'react';
import {supabase} from './lib/supabase';
import {alarm,allowed} from '../supabase/functions/push/policy';

export function PushPilot({uid,kv,ws,name,draft,finish,routines}:{routines?:Data;uid:string;kv:KV;ws:string;name:string;draft?:Timed;finish?:(s:string)=>void}){
 const prefix='push-label:'+ws+':';
 const [labels,list]=useState<[string,string][]>([]);
 const [title,edit]=useState(draft?.title??'');
 useEffect(()=>{if(!draft)void kv.entries<string>(prefix).then(list).catch(()=>say('Local labels unavailable.'))},[prefix,kv,draft]);
 const [time,set]=useState(draft?.when??''),[message,say]=useState(''),[busy,lock]=useState(false);
 const [ready,mark]=useState(false);
 const [used,usedTest]=useState(false);
 function existing(state:string,test:boolean){
  if(!['pending','processed','expired'].includes(state))return false;
  if(test)usedTest(true);
  say((test?'Test':'Reminder')+({pending:' already queued.',processed:' already processed. Check your iPhone for delivery.',expired:' expired before processing.'} as Record<string,string>)[state]+' No duplicate queued.');
  return true;
 }
 async function check(){
  try{
   if((await supabase.auth.getSession()).data.session?.user.id!==uid)throw Error();
   const {data,error}=await supabase.functions.invoke('push',{body:{action:'ready'}});
   if(error)throw Error();
   mark(true);usedTest(false);
   if(existing(data?.state,true))return;
   mark(true);say('Ready. Enable only on your own installed iPhone.');
  }catch{say('Pilot unavailable or disabled. No permission requested.')}
 }
 const [mode,choose]=useState('daily'),[clock,at]=useState('');
 const live=useRef(true);
 useEffect(()=>{live.current=true;return ()=>{live.current=false}},[]);
 const habits=routines?.habits.filter(h=>h.active&&h.workspace_id===ws)??[];
 const preview=()=>checkWeek(Date.now(),clock,mode,ws,habits,routines?.habit_logs??[]);
 const slots=preview();
 const purpose=habits.find(h=>'habit:'+h.id===mode)?.title??(mode==='daily'?'Daily briefing':'Weekday check-in');
 const running=useRef(false);
 async function run(action:'status'|'enable'|'confirm'|'disable'|'week',when?:string){
  if(running.current)return;
  if(!matchMedia('(display-mode: standalone)').matches||!('PushManager' in window)||!('Notification' in window)){
   say('Open Life OS from the iPhone Home Screen on iOS 16.4 or later.');return;
  }
  if(action==='confirm'&&!alarm(when,Date.now()))return say('Choose a future Ghana time within 90 days.');
  if(draft&&draft.day!==localDay())return say('The day changed. Cancel and ask again.');
  if(action==='week'){
   if(!slots.length||slots.join()!==preview().join())return say('Dates changed. Review again.');
   if(!confirm(name+' · '+purpose+' · Ghana time\n'+slots.join('\n').replace(/T/g,' ')+'\nQueue these neutral alerts? Cancellation clears ALL pending device reminders.'))return;
  }else if(action!=='status'&&action!=='enable'&&!confirm(action==='disable'?'Turn off this device and cancel its pending reminders?':
    when==='test'?'Queue one neutral test notification?':(draft?name+' · '+title.trim()+' — ':'')+'Queue one check-in at '+when?.replace('T',' ')+' Ghana time?'))return;
  running.current=true;lock(true);say('');
  try{
   if(action==='enable'&&await Notification.requestPermission()!=='granted')return say('Permission was not granted.');
   if((await supabase.auth.getSession()).data.session?.user.id!==uid)throw Error();
   if(action==='status'&&Notification.permission!=='granted')return say('Notifications are not allowed. Check iPhone Settings for Life OS.');
   const registration=await navigator.serviceWorker.getRegistration();
   if(!registration?.active)return say('App worker not ready. Reopen Life OS online.');
   const pm=registration.pushManager;
   const sub=await pm.getSubscription()??(action==='enable'?await pm.subscribe({userVisibleOnly:true,applicationServerKey:import.meta.env.VITE_PUSH_PUBLIC}):null);
   if(!sub||!allowed(sub.endpoint))return say('An enabled Apple push subscription is required.');
   if(action==='week'){
    const results:string[]=[];
    for(const slot of slots){
     try{
      if(!live.current||(await supabase.auth.getSession()).data.session?.user.id!==uid||!live.current)break;
      const {error,data}=await supabase.functions.invoke('push',{body:{action:'confirm',endpoint:sub.endpoint,when:slot}});
      if(error)throw Error();
      results.push(slot.slice(5,10)+' '+(data?.state==='pending'?'already queued':data?.state?'already used':'queued'));
     }catch{results.push(slot.slice(5,10)+' unknown');break}
    }
    return say(clock+' Ghana · '+results.join(' · ')+'. '+(slots.length-results.length)+' unsent. Delivery unverified.');
   }
   const {data,error}=await supabase.functions.invoke('push',{body:{action,endpoint:sub.endpoint,when}});
   if(action==='status'){
    if(error?.context?.status===409)return say('This subscription does not match the registered device. No reminder sent.');
    if(error)throw Error();
    return say('Permission granted and device registered. Delivery still depends on Focus and connectivity. No alert sent.');
   }
   if(error)throw Error();
   if(action==='confirm'&&existing(data?.state,when==='test'))return;
   if(draft&&when){
    try{await kv.set(prefix+when,title.trim())}
    catch{return finish?.('Queued once. Local label unavailable. Do not retry.')}
    return finish?.('Queued once for '+when.replace('T',' ')+' Ghana time. See Life for the local label.');
   }
   if(when==='test')usedTest(true);
   if(action==='disable'){await sub.unsubscribe();usedTest(false)}
   say(action==='enable'?'Enabled on this iPhone.':action==='disable'?'Disabled.':'Queued once. Delivery may be delayed or missed.');
  }catch{say('Status unknown. Check availability before trying again.')}
  finally{running.current=false;lock(false)}
 }
 if(draft)return <div style={{display:'grid',gap:8}}>
  <small>{name} · {draft.source} · One time only. The original stays unchanged. Your label stays on this device in Life. The alert says “Time to check in.” Enable first in Life.</small>
  <label>Reminder label<input style={{width:'100%'}} maxLength={160} value={title} onChange={e=>edit(e.target.value)} disabled={busy}/></label>
  <label>Ghana time<input type="datetime-local" style={{width:'100%',minWidth:0}} value={time} onChange={e=>set(e.target.value)} disabled={busy}/></label>
  <button disabled={busy||!time||!title.trim()} onClick={()=>run('confirm',time)}>Confirm one reminder</button>
  <button disabled={busy} onClick={()=>finish?.('Cancelled. No new request sent.')}>Cancel reminder</button>
  <small>{message}</small></div>;
 return <details><summary>iPhone reminders · pilot</summary>
  <p>One installed device. Apple receives a push signal. The lock screen shows “Time to check in.” Delivery depends on connectivity and Focus. Disable before sharing your device.</p>
   {!ready&&<button onClick={check}>Check availability</button>}
  <fieldset disabled={busy||!ready}><button onClick={()=>run('enable')}>Enable on this iPhone</button>
   <button onClick={()=>run('status')}>Check this device</button>
   <button disabled={used} onClick={()=>run('confirm','test')}>Test once</button>
   <label>Ghana time<input type="datetime-local" value={time} onChange={e=>set(e.target.value)}/></label>
   <button onClick={()=>run('confirm',time)}>Review reminder</button>
   <details><summary>Repeat for seven days · {name}</summary>
    <p>Today and the next six days. No renewal. Quiet hours for repeats are 21:00–06:00 Ghana time. Delivery may be late.</p>
    <label>Check-in<select value={mode} onChange={e=>choose(e.target.value)} style={{maxWidth:'100%'}}>
     <option value="daily">Daily briefing</option><option value="weekdays">Weekday check-in</option>
     {habits.map(h=><option key={h.id} value={'habit:'+h.id}>{h.title}</option>)}
    </select></label>
    <label>Repeat time<input type="time" value={clock} onChange={e=>at(e.target.value)}/></label>
    <p>{slots.length?slots.map(t=>t.replace('T',' ')).join(' · '):'Choose a daytime slot with upcoming dates.'}</p>
    <small>Open Today for priorities and habits. Only times are scheduled. Later habit changes won’t cancel alerts. Matching times share one alert. Disabling cancels all pending reminders.</small>
    <button disabled={!slots.length} onClick={()=>run('week')}>Review repeated alerts</button>
   </details>
   <button onClick={()=>run('disable')}>Disable and cancel pending</button></fieldset>
  {!!labels.length&&<p>{name} · Local receipts only. Removing a label does not cancel delivery.</p>}
  {labels.map(([key,label])=><p key={key}>{key.slice(prefix.length).replace('T',' ')} · {label} <button onClick={()=>void kv.del(key).then(()=>list(labels.filter(([k])=>k!==key))).catch(()=>say('Could not remove label.'))}>Remove label</button></p>)}
  <p role="status">{message}</p></details>
}
