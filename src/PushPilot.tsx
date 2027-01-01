import {useState,useRef} from 'react';
import {supabase} from './lib/supabase';
import {alarm,allowed} from '../supabase/functions/push/policy';

export function PushPilot({uid}:{uid:string}){
 const [time,set]=useState(''),[message,say]=useState(''),[busy,lock]=useState(false);
 const [ready,mark]=useState(false);
 async function check(){
  try{
   if((await supabase.auth.getSession()).data.session?.user.id!==uid)throw Error();
   if((await supabase.functions.invoke('push',{body:{action:'ready'}})).error)throw Error();
   mark(true);say('Ready. Enable only on your own installed iPhone.');
  }catch{say('Pilot unavailable or disabled. No permission requested.')}
 }
 const running=useRef(false);
 async function run(action:'enable'|'confirm'|'disable',when?:string){
  if(running.current)return;
  if(!matchMedia('(display-mode: standalone)').matches||!('PushManager' in window)||!('Notification' in window)){
   say('Open Life OS from the iPhone Home Screen on iOS 16.4 or later.');return;
  }
  if(action==='confirm'&&!alarm(when,Date.now()))return say('Choose a future Ghana time within 90 days.');
  if(action!=='enable'&&!confirm(action==='disable'?'Turn off this device and cancel its pending reminders?':
    when==='test'?'Queue one neutral test notification?':'Queue one check-in at '+when?.replace('T',' ')+' Ghana time?'))return;
  running.current=true;lock(true);say('');
  try{
   if(action==='enable'&&await Notification.requestPermission()!=='granted')return say('Permission was not granted.');
   if((await supabase.auth.getSession()).data.session?.user.id!==uid)throw Error();
   const pm=(await navigator.serviceWorker.ready).pushManager;
   const sub=await pm.getSubscription()??(action==='enable'?await pm.subscribe({userVisibleOnly:true,applicationServerKey:import.meta.env.VITE_PUSH_PUBLIC}):null);
   if(!sub||!allowed(sub.endpoint))return say('An enabled Apple push subscription is required.');
   const {error}=await supabase.functions.invoke('push',{body:{action,endpoint:sub.endpoint,when}});
   if(error)throw Error();
   if(action==='disable')await sub.unsubscribe();
   say(action==='enable'?'Enabled on this iPhone.':action==='disable'?'Disabled.':'Queued once. Delivery may be delayed or missed.');
  }catch{say('Could not confirm. Check your connection, device or an existing reminder.')}
  finally{running.current=false;lock(false)}
 }
 return <details><summary>iPhone reminders · pilot</summary>
  <p>One installed device. Apple receives a push signal. The lock screen shows “Time to check in.” Delivery depends on connectivity and Focus. Disable before sharing your device.</p>
   {!ready&&<button onClick={check}>Check availability</button>}
  <fieldset disabled={busy||!ready}><button onClick={()=>run('enable')}>Enable on this iPhone</button>
   <button onClick={()=>run('confirm','test')}>Test once</button>
   <label>Ghana time<input type="datetime-local" value={time} onChange={e=>set(e.target.value)}/></label>
   <button onClick={()=>run('confirm',time)}>Review reminder</button>
   <button onClick={()=>run('disable')}>Disable and cancel pending</button></fieldset>
  <p role="status">{message}</p></details>
}
