import {useAwareness} from './awareness';
import {PushPilot} from './PushPilot';
import {Thoughts} from './Thoughts';
import {preferredSpace} from './lib/ownerTalk';
import {canQueue,marker} from './lib/reminder';
import {safeStep} from './lib/steps';
import {localDay} from './lib/planner';
import {markSnapshot,recent} from './lib/across';
import { unchanged } from './lib/complete';
import { Inbox } from './Inbox';
import {blank,type Batch,type MoneyDraft} from './lib/inbox';
import { Finance } from './Finance';
import { Icon, Owl } from './marks';
import './workspace.css';
import './inbox.css';
import { GoogleCalendar } from './GoogleCalendar';
import { Mail } from './Mail';
import { Agenda } from './Agenda';
import { agendaEnabled } from './lib/types';
import { Gai } from './Gai';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './lib/supabase';
import { fetchAll, loadCache, loadWorkspaces, saveCache, saveWorkspaces } from './lib/api';
import { idbKV, purgeLegacyShared } from './lib/kv';
import { Outbox, type Mutation } from './lib/outbox';
import { cacheApplied, overlay } from './lib/overlay';
import { createSyncEngine, webLocksExclusive } from './lib/sync';
import { supabaseTransport } from './lib/transport';
import { ENTITIES, emptyData, type Data, type Entity, type Workspace } from './lib/types';
import { GoalsView, TasksView, type Actions } from './views';

declare const __BUILD_ID__: string;

import {Theme} from './Theme';
const reloadApp=async()=>{
        if(!navigator.onLine)return alert('Connect first to check for updates.');
        if(!confirm('Reload Life OS? Save your work first. Unsaved drafts will close.'))return;
        try{
          const reg=await navigator.serviceWorker?.getRegistration();
          await reg?.update();
          const next=reg?.installing??reg?.waiting;
          if(next&&next.state!=='activated'){
            await new Promise<void>((resolve,reject)=>{
              const timeout=setTimeout(reject,15000);
              next.addEventListener('statechange',()=>{
                if(next.state==='activated'){clearTimeout(timeout);resolve()}
              });
            });
          }
          location.reload();
        }catch{alert('Update not confirmed. Close Life OS and reopen it online.')}
      };

let attached=!!navigator.serviceWorker?.controller;
let newerShell=false;
navigator.serviceWorker?.addEventListener('controllerchange',()=>{
 if(attached){
  newerShell=true;
  window.dispatchEvent(new Event('life-update'));
 }
 attached=true;
});

function UpdateNotice(){
 const [available,show]=useState(newerShell);
 useEffect(()=>{
  const sw=navigator.serviceWorker;
  if(!sw)return;
  let last=0;
  function changed(){
   show(newerShell);
  }
  function check(){
   if(document.hidden||!navigator.onLine||Date.now()-last<60000)return;
   last=Date.now();
   void sw.getRegistration().then(r=>r?.update()).catch(()=>{});
  }
  window.addEventListener('life-update',changed);changed();
  document.addEventListener('visibilitychange',check);
  window.addEventListener('pageshow',check);
  window.addEventListener('online',check);
  return ()=>{
   window.removeEventListener('life-update',changed);
   document.removeEventListener('visibilitychange',check);
   window.removeEventListener('pageshow',check);
   window.removeEventListener('online',check);
  };
 },[]);
 return available?<aside role="status" style={{position:'fixed',top:'calc(env(safe-area-inset-top, 0px) + 6px)',left:'4%',right:'4%',zIndex:9999,background:'var(--paper)',color:'var(--ink)',padding:10,borderRadius:14,boxShadow:'0 4px 14px #0003'}}>
   Update ready · Save drafts first. <button onClick={reloadApp}>Reload</button> <button onClick={()=>{newerShell=false;show(false)}}>Later</button>
 </aside>:null;
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const close = (e: Event) => document.querySelectorAll<HTMLDetailsElement>('.menu[open]').forEach(menu=>{
      if (e instanceof KeyboardEvent) {
        if (e.key !== 'Escape') return;
        if (menu.contains(document.activeElement)) menu.querySelector('summary')?.focus();
      } else if (menu.contains(e.target as Node)) return;
      menu.open=false;
    });
    document.addEventListener('click',close);
    document.addEventListener('keydown',close);
    purgeLegacyShared();
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setReady(true); });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => {
      document.removeEventListener('click',close);
      document.removeEventListener('keydown',close);
      sub.subscription.unsubscribe();
    };
  }, []);
  if (!ready) return <p style={{ padding: 20 }}>Loading…</p>;
  if (!session) return (
    <main className="login"><UpdateNotice/>
      <Owl/><h1>My Life OS</h1>
      <button className="primary"
        onClick={() => supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname } })}>
        Sign in with Google
      </button>
      <p style={{ color: '#667085', fontSize: 12 }}>build {__BUILD_ID__}</p>
    </main>
  );
  // key => all state is discarded and rebuilt when the account changes
  return <Home key={session.user.id} session={session} />;
}

function Home({ session }: { session: Session }) {
  const uid = session.user.id;
  const ctx = useMemo(() => {
    const kv = idbKV(uid);                       // storage partitioned by account
    return { kv, outbox: new Outbox(kv, uid, undefined, undefined, webLocksExclusive(`lifeos-outbox-${uid}`)) };
  }, [uid]);
  const { kv, outbox } = ctx;

  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [owned,setOwned]=useState<Workspace[]>([]);
  const [batches,setBatches]=useState<Record<string,Batch>>({});
  const [payment,passDraft]=useState<MoneyDraft>();
  const [ws, setWs] = useState('');
  function chooseWorkspace(id:string){
    if(!workspaces.some(w=>w.id===id))return;
    setWs(id);
    void kv.set('last-workspace',id).catch(()=>setNote('Workspace preference could not be saved on this device.'));
  }
  const [tab, setTab] = useState<'goals' | 'tasks' | 'agenda' | 'life' | 'finance' | 'mail' | 'gai'>(agendaEnabled ? 'agenda' : 'goals');
  const [homeVisit,setHomeVisit] = useState(0);
  const [mobile,setMobile] = useState(() => matchMedia('(max-width: 920px)').matches);
  useEffect(() => {
    const query = matchMedia('(max-width: 920px)');
    const resize = () => setMobile(query.matches);
    query.addEventListener('change', resize);
    return () => query.removeEventListener('change', resize);
  }, []);
  const tabs = ['goals','tasks','gai'] as const;
  function navigate(next: typeof tab) {
    setTab(next);
    if(next!=='finance') passDraft(undefined);
    if (next==='agenda') setHomeVisit(v=>v+1);
    window.scrollTo(0,0);
  }

  const [loaded, setLoaded] = useState('');
  const [data, setData] = useState<Data>(emptyData());
  const [allMuts, setMuts] = useState<Mutation[]>([]);
  useAwareness(uid,kv,owned,ws,tab,outbox);
  const [online, setOnline] = useState(navigator.onLine);
  const [note, setNote] = useState('');
  const wsRef = useRef(''); wsRef.current = ws;
  const seq = useRef(0);
  const localSeq = useRef(0);
  const exclusive = useMemo(() => webLocksExclusive(`lifeos-sync-${uid}`),[uid]);
  const current = useRef(true);
  useEffect(() => {
    current.current = true;
    return () => { current.current = false; ++seq.current; };
  }, []);

  const showLocal = useCallback(async (w: string, my?: number) => {
    if (!current.current || wsRef.current !== w) return false;
    const read = ++localSeq.current;
    const [cache, m] = await Promise.all([loadCache(kv, w), outbox.list()]);
    if (!current.current || read !== localSeq.current || wsRef.current !== w || (my !== undefined && my !== seq.current)) return false;
    const next = emptyData();
    for (const e of ENTITIES) (next as any)[e] = overlay(cache[e] as any[], m, w, e);
    setMuts(m); setData(next); setLoaded(w); return true;
  }, [kv, outbox]);

  const engine = useMemo(() => createSyncEngine({
    outbox, transport: supabaseTransport(supabase), runExclusive: exclusive,
    onApplied: (m,version) => cacheApplied(kv,m,version),
    onChange: () => { if (wsRef.current) void showLocal(wsRef.current); },
  }), [outbox, exclusive, kv, showLocal]);

  const refresh = useCallback(async (w: string) => {
    if (!w) return;
    const my = ++seq.current;                    // a newer refresh invalidates this one
    if (!(await showLocal(w, my)) || !navigator.onLine) return;
    const s = await engine.flush();
    if (my !== seq.current) return;
    if (s.stopped === 'auth') {
      setNote('Session problem — sign in again to sync. Your changes are kept on this device.');
      return;
    }
    setNote('');
    try {
      let server: Data, g: number, tries = 0;
      do { g = engine.generation; server = await fetchAll(supabase, w); } while ((engine.generation !== g || engine.busy) && ++tries < 3); // outbox changed mid-fetch => fetch again
      await exclusive(async () => {
        if (!current.current || my !== seq.current || engine.generation !== g || engine.busy) return;
        markSnapshot(kv,w);
        await saveCache(kv, w, server);
        markSnapshot(kv,w,Date.now());
      });
      await showLocal(w, my);
    } catch { /* keep the cached view */ }
  }, [engine, kv, showLocal, exclusive]);

  useEffect(() => {
    (async () => {
      const [cached,last] = await Promise.all([loadWorkspaces(kv),kv.get<string>('last-workspace').catch(()=>undefined)]);
      if (!current.current) return;
      if (cached.length) { setWorkspaces(cached); setWs(w => w || preferredSpace(cached,last)); }
      if (!navigator.onLine) return;
      const { data: list } = await supabase.rpc('ensure_default_workspaces');
      if (list && current.current) {
        const allowed = list as Workspace[];
        await saveWorkspaces(kv, allowed);
        setOwned(list.filter((w: Workspace & {owner_id?:string})=>w.owner_id===uid));
        setWorkspaces(allowed);
        setWs(w => allowed.some(item => item.id === w) ? w : preferredSpace(allowed,last));
      }
    })();
  }, [kv]);
  useEffect(() => { void refresh(ws); }, [ws, refresh]);
  useEffect(() => {
    const on = () => { setOnline(true); void refresh(wsRef.current); }, off = () => setOnline(false);
    const vis = () => { if (document.visibilityState === 'visible') void refresh(wsRef.current); };
    const timer = setInterval(() => { if (document.visibilityState === 'visible' && navigator.onLine) void refresh(wsRef.current); }, 30_000);
    addEventListener('online', on); addEventListener('offline', off); document.addEventListener('visibilitychange', vis);
    return () => { clearInterval(timer); removeEventListener('online', on); removeEventListener('offline', off); document.removeEventListener('visibilitychange', vis); };
  }, [refresh]);

  const act: Actions = useMemo(() => ({
    create: (entity, payload) => engine.submit({ entity, kind: 'create', entityId: crypto.randomUUID(), workspaceId: wsRef.current, baseVersion: null, payload }),
    update: (entity, row, payload) => engine.submit({ entity, kind: 'update', entityId: row.id, workspaceId: wsRef.current, baseVersion: row.version, payload }),
    remove: (entity, row) => engine.submit({ entity, kind: 'delete', entityId: row.id, workspaceId: wsRef.current, baseVersion: row.version, payload: {} }),
  }), [engine]);

  async function signOut(wipe: boolean) {
    const unsynced = (await outbox.list()).length;
    if (unsynced) {
      const ok = confirm(wipe
        ? `${unsynced} change(s) have not synced and will be permanently lost. Clear this device anyway?`
        : `${unsynced} change(s) have not synced yet. They stay on this device and sync next time you sign in as ${session.user.email}. Sign out?`);
      if (!ok) return;
    }
    if (wipe) {
      current.current = false;
      ++seq.current;
      await exclusive(() => kv.wipe());
      try { for (const key of Object.keys(localStorage)) if(key.startsWith("gai:paid:v1:"+uid+":")) localStorage.removeItem(key); } catch { /* Device storage unavailable */ }
    }
    const { error } = await supabase.auth.signOut();
    if (error) {
      current.current = true;
      if (wipe) { setData(emptyData()); setLoaded(''); setMuts([]); setWs(''); setWorkspaces([]); }
      setNote('Sign-out failed. Reconnect and retry before leaving this device.');
    }
  }

  function visit(id:string,goals:boolean|'tasks'){
    if(!owned.some(w=>w.id===ws)||!owned.some(w=>w.id===id))return;
    chooseWorkspace(id);
    navigate(goals==='tasks'?'tasks':goals?'goals':'agenda');
  }

  const batch=batches[ws]??blank;
  const change=(value:Batch)=>setBatches(all=>({...all,[ws]:value}));
  const canSpend=import.meta.env.VITE_FINANCE==='true';
  const workspace = workspaces.find(w => w.id === ws);
  const muts = allMuts.filter(m => m.workspaceId === ws && m.userId === uid);
  const pending = muts.filter(m => m.status === 'pending').length;
  const conflictRefs = [...new Map(muts.filter(m => m.status === 'conflict').map(m => [`${m.entity}:${m.entityId}`, m])).values()];
  const rejected = muts.filter(m => m.status === 'rejected');
  const label = (entity: Entity, id: string) =>
    (data[entity] as { id: string; workspace_id: string; title: string }[]).find(r => r.workspace_id === ws && r.id === id)?.title
    ?? (muts.find(m => m.entity === entity && m.entityId === id && m.payload.title)?.payload.title as string | undefined)
    ?? muts.find(m => m.entity === entity && m.entityId === id)?.serverState?.title ?? `a ${entity.slice(0, -1)}`;
  const mine = (m: Mutation) => m.kind === 'delete' ? 'delete it' : `set ${Object.entries(m.payload).map(([k, v]) => `${k} = ${JSON.stringify(v)}`).join(', ')}`;

  return (
    <main className="shell"><UpdateNotice/>
      <header className="top">
        {agendaEnabled && !mobile ? <button className="brand home" aria-pressed={tab==='agenda'} onClick={()=>navigate('agenda')}>
          <Owl/><span>Life OS</span>Today
        </button> : <div className="brand"><Owl/>Life OS</div>}
        <label className="switch"><Icon name="layers"/>
          <select aria-label="Workspace" value={ws} onChange={e => {passDraft(undefined); if(tab==='finance') navigate(agendaEnabled?'agenda':'goals'); chooseWorkspace(e.target.value)}}>
            {workspaces.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select><Icon name="down"/>
        </label>
        {!mobile && canSpend && workspace?.kind==='personal' &&
          <button className="financeTab" aria-pressed={tab==='finance'} onClick={()=>navigate('finance')}>Money</button>}
        <span className={'sync'+(online?'':' offline')} title={online?'Online':'Offline'}>
          <Icon name="cloud"/><span>{online?'Online':'Offline'}</span>{pending>0 && <b>{pending} pending</b>}
        </span>
        <details className="profile menu">
          <summary aria-label="Account">{session.user.email?.[0].toUpperCase() ?? 'U'}</summary>
          <div className="pop">
            <small>{session.user.email}</small><Theme/><button onClick={reloadApp}>Update · {__BUILD_ID__.split("-")[0]}</button>
            <button onClick={()=>signOut(false)}>Sign out</button>
            <button className="danger" onClick={()=>confirm('Sign out and erase this account’s local data from this device?') && signOut(true)}>Sign out &amp; clear device</button>
          </div>
        </details>
        {mobile?<nav aria-label="Main" className="dock">
          <button title="Today" aria-label="Today" aria-pressed={tab==='agenda'} onClick={()=>navigate('agenda')}><Icon name="home"/></button>
          <button title="Plan" aria-label="Plan" aria-pressed={tab==='tasks'||tab==='goals'} onClick={()=>navigate('tasks')}><Icon name="layers"/></button>
          <button title="Gai" aria-label="Gai" className="tab-gai" aria-pressed={tab==='gai'} onClick={()=>navigate('gai')}><Owl/></button>
          <button title="Money" aria-label="Money" aria-pressed={tab==='finance'} onClick={()=>navigate('finance')}><Icon name="wallet"/></button>
          <button title="Life" aria-label="Life" aria-pressed={tab==='life'} onClick={()=>navigate('life')}><Icon name="grid"/></button>
        </nav>:<nav aria-label="Main">
          {tabs.map(t=><button key={t} className={'tab-'+t} onClick={()=>navigate(t)} aria-pressed={tab===t}>
            {t==='gai'?<Owl/>:<Icon name={t}/>}{t==='goals'?'Goals':t==='tasks'?'Tasks':'Gai'}
          </button>)}
          <button onClick={()=>navigate('life')} aria-pressed={tab==='life'}>Life</button>
          {workspace?.kind==='personal' && owned.some(w=>w.id===ws) && import.meta.env.VITE_MAIL_ENABLED === 'true' && <button onClick={()=>navigate('mail')} aria-pressed={tab==='mail'}>Gmail</button>}

        </nav>}
      </header>
      <div className="content">
      {mobile&&(tab==='goals'||tab==='tasks')&&<div className="planSwitch" role="group" aria-label="Plan">
        <button aria-pressed={tab==='tasks'} onClick={()=>navigate('tasks')}>Tasks</button>
        <button aria-pressed={tab==='goals'} onClick={()=>navigate('goals')}>Goals &amp; projects</button>
      </div>}
      {tab==='life'&&<section className="life">
        <h1>Life</h1>
        {import.meta.env.VITE_PUSH_PUBLIC&&workspace&&owned.some(w=>w.id===ws)&&<PushPilot routines={loaded===ws&&online&&recent(kv,ws,Date.now())?data:undefined} key={uid+ws} uid={uid} kv={kv} ws={ws} name={workspace.name}/>}
        <h3>In {workspace?.name}</h3>
        <button onClick={()=>navigate('gai')}><Icon name="layers"/>Review inbox · {batch.items.length}</button>
        <button onClick={()=>navigate('agenda')}><Icon name="date"/>Calendar &amp; habits</button>
        {workspace?.kind==='personal'&&owned.some(w=>w.id===ws)&&(import.meta.env.VITE_MAIL_ENABLED==='true'
          ?<button onClick={()=>navigate('mail')}>Gmail</button>
          :<details><summary>Gmail · Not connected</summary><p>Search is off. Setup requires separate read-only mailbox consent. No email is accessed. Draft text locally in Gai → Actions → Research &amp; drafts.</p></details>)}
        {workspace&&owned.some(w=>w.id===ws)&&<Thoughts key={ws} uid={uid} space={workspace}/>}
        <h3>Planned</h3>
        <p>Journal, knowledge library, weekly review, automations, search and integrations.</p>
      </section>}
      {note && <p role="alert" style={{ color: '#b54708' }}>{note}</p>}

      {conflictRefs.length > 0 && <section style={{ border: '1px solid #f79009', borderRadius: 10, padding: 12, margin: '12px 0' }}>
        <b>Needs your decision</b>
        {conflictRefs.map(m => {
          const s = m.serverState;
          return <div key={`${m.entity}:${m.entityId}`} style={{ padding: '8px 0', borderTop: '1px solid #eee' }}>
            <div>“{label(m.entity, m.entityId)}” was changed elsewhere ({s?.deleted ? 'it was deleted' : `server now has ${JSON.stringify(s?.fields ?? {})}`}). Your queued change: {mine(m)}.</div>
            <button onClick={() => engine.resolveConflict(m.entity, m.entityId, 'theirs')}>Keep theirs</button>{' '}
            {!s?.deleted && <button onClick={() => engine.resolveConflict(m.entity, m.entityId, 'mine')}>Apply mine</button>}
          </div>;
        })}
      </section>}

      {rejected.length > 0 && <section style={{ border: '1px solid #d92d20', borderRadius: 10, padding: 12, margin: '12px 0' }}>
        <b>Could not be saved</b>
        {rejected.map(m => <div key={m.key} style={{ padding: '8px 0', borderTop: '1px solid #eee' }}>
          <div>{m.kind} {m.entity.slice(0, -1)} “{label(m.entity, m.entityId)}” — {m.error}</div>
          <button onClick={() => engine.retryRejected(m.key)}>Retry</button> <button onClick={() => engine.discard(m.key)}>Discard</button>
        </div>)}
      </section>}

      {import.meta.env.VITE_CALENDAR_ENABLED === 'true' && workspace?.kind==='personal' && owned.some(w=>w.id===ws) && tab === 'agenda' &&
        <GoogleCalendar local={loaded===ws&&online&&recent(kv,ws,Date.now())?data.events:undefined} key={'calendar-'+ws} workspace={ws} />}
      {tab==='finance'&&(!canSpend||workspace?.kind!=='personal')&&<section className="life">
        <h1>Money</h1><p>Available only in a personal workspace. Choose Personal in the workspace menu above.</p>
        {canSpend&&owned.filter(w=>w.kind==='personal').map(w=><button key={w.id} onClick={()=>chooseWorkspace(w.id)}>Switch to {w.name}</button>)}
      </section>}
      {tab==='finance' && import.meta.env.VITE_FINANCE==='true' && workspace?.kind==='personal' &&
        <Finance key={ws} ws={ws} uid={uid} draft={payment} finish={(id)=>{
          passDraft(undefined);
          setBatches(all=>({...all,[ws]:{...all[ws],items:(all[ws]?.items??[]).filter(i=>i.id!==id)}}));
        }} />}
      {tab === 'mail' && import.meta.env.VITE_MAIL_ENABLED==='true' && workspace?.kind==='personal' && owned.some(w=>w.id===ws) && <Mail key={uid+ws} workspace={ws} owned={owned} data={data} queue={(workspaceId,entityId,payload)=>{
        if(!current.current||wsRef.current!==ws||!owned.some(w=>w.id===ws)||!owned.some(w=>w.id===workspaceId)) throw Error();
        return engine.submit({workspaceId,entityId,entity:'tasks',kind:'create',payload,baseVersion:null});
      }} />}
      {tab === 'gai' && workspace && loaded===ws && <Gai reviewTurn={items=>{
        if(batch.busy||!owned.some(w=>w.id===ws)||wsRef.current!==ws)return false;
        const fresh=items.filter(i=>!batch.items.some(b=>b.kind===i.kind&&b.title===i.title&&b.day===i.day));
        if(!fresh.length||batch.items.length+fresh.length>20)return false;
        change({...batch,items:[...fresh.map(i=>({...i,destination:owned.some(w=>w.id===i.destination)?i.destination:i.sourceText?'':ws})),...batch.items]});
        return true;
      }} uid={uid} createReminder={r=>exclusive(async()=>{
        const [cache,queue]=await Promise.all([loadCache(kv,ws),outbox.list()]);
        if(!current.current||wsRef.current!==ws||!owned.some(w=>w.id===ws)||!recent(kv,ws,Date.now())||
          !canQueue(r,ws,localDay(),cache.tasks,queue))throw Error();
        await act.create('tasks',{title:marker+r.title,due:r.due,priority:'Medium'});
      })} createStep={(source,payload)=>exclusive(async()=>{
        const [cache,queue]=await Promise.all([loadCache(kv,ws),outbox.list()]);
        if(!current.current||wsRef.current!==ws||!owned.some(w=>w.id===ws)||!recent(kv,ws,Date.now())||
          !safeStep(source,ws,localDay(),cache,queue,payload))throw Error();
        await act.create('tasks',payload);
      })} owned={owned} visit={visit} today={()=>navigate('agenda')} openTasks={()=>navigate('tasks')} complete={owned.some(w=>w.id===ws)?row=>exclusive(async()=>{
        const [cache,queue]=await Promise.all([loadCache(kv,ws),outbox.list()]);
        if(!current.current || wsRef.current!==ws || !unchanged(row,cache.tasks,ws) ||
          queue.some(m=>m.workspaceId===ws && m.entity==='tasks' && m.entityId===row.id)) throw Error();
        await act.update('tasks',row,{done:true});
      }):undefined} initialDump={!!batch.items.length || !!batch.text} key={ws} workspace={workspace} data={data} kv={kv} create={act.create}>
        <Inbox {...{ws,owned,batch,change,data,kv,uid}} move={(next,id)=>{
          if(!owned.some(w=>w.id===next)||next===ws)return;
          const dest=batches[next]??blank;
          const item=batch.items.find(i=>i.id===id);
          if(!item||dest.busy||batch.busy||!owned.some(w=>w.id===ws))return;
          if(dest.items.length>=20){alert('Review the destination inbox first. Maximum 20 items.');return}
          setBatches(all=>({...all,[ws]:{...batch,items:batch.items.filter(i=>i.id!==id)},[next]:{...dest,items:[...dest.items,{...item,destination:next,chosen:false,link:''}]}}));
          chooseWorkspace(next);
        }} submit={(workspaceId,entityId,entity,payload)=>{
          if(!current.current||wsRef.current!==ws||!owned.some(w=>w.id===ws)||!owned.some(w=>w.id===workspaceId)) throw Error();
          return engine.submit({workspaceId,entityId,entity,kind:'create',payload,baseVersion:null});
        }} handoff={draft=>{passDraft(draft);navigate('finance')}}/>
      </Gai>}
      {tab === 'agenda' && agendaEnabled && workspace && loaded === ws &&
        <Agenda owned={owned} visit={visit} talk={()=>navigate('gai')} context={owned.some(w=>w.id===ws)?kv:undefined} key={ws} homeVisit={homeVisit} uid={uid} workspace={workspace} data={data} act={act}
          log={(id, payload) => {
            if (wsRef.current !== ws) throw Error('Changed workspace');
            return engine.submit({entity:'habit_logs', kind:'create', entityId:id, workspaceId:ws, baseVersion:null, payload});
          }} />}
      {ws && loaded === ws && tab !== 'life' && tab !== 'finance' && tab !== 'mail' && tab !== 'agenda' && tab !== 'gai' && (tab === 'goals' ? <GoalsView key={ws} data={data} act={act} /> : <TasksView key={ws} data={data} act={act} />)}
      </div>
      <footer>Life OS · build {__BUILD_ID__} <button onClick={reloadApp}>Check for updates</button></footer>
    </main>
  );
}
