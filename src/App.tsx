import { Finance } from './Finance';
import { Icon, Owl } from './marks';
import './workspace.css';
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
    <main className="login">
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
  const [ws, setWs] = useState('');
  const [tab, setTab] = useState<'goals' | 'tasks' | 'agenda' | 'finance' | 'mail' | 'gai'>(agendaEnabled ? 'agenda' : 'goals');
  const [homeVisit,setHomeVisit] = useState(0);
  const [mobile,setMobile] = useState(() => matchMedia('(max-width: 920px)').matches);
  useEffect(() => {
    const query = matchMedia('(max-width: 920px)');
    const resize = () => setMobile(query.matches);
    query.addEventListener('change', resize);
    return () => query.removeEventListener('change', resize);
  }, []);
  const tabs = mobile ? ['goals','gai','tasks'] as const : ['goals','tasks','gai'] as const;
  function navigate(next: typeof tab) {
    setTab(next);
    if (next==='agenda') setHomeVisit(v=>v+1);
    window.scrollTo(0,0);
  }

  const [loaded, setLoaded] = useState('');
  const [data, setData] = useState<Data>(emptyData());
  const [allMuts, setMuts] = useState<Mutation[]>([]);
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
        await saveCache(kv, w, server);
      });
      await showLocal(w, my);
    } catch { /* keep the cached view */ }
  }, [engine, kv, showLocal, exclusive]);

  useEffect(() => {
    (async () => {
      const cached = await loadWorkspaces(kv);
      if (!current.current) return;
      if (cached.length) { setWorkspaces(cached); setWs(w => w || cached[0].id); }
      if (!navigator.onLine) return;
      const { data: list } = await supabase.rpc('ensure_default_workspaces');
      if (list && current.current) {
        const allowed = list as Workspace[];
        await saveWorkspaces(kv, allowed);
        setWorkspaces(allowed);
        setWs(w => allowed.some(item => item.id === w) ? w : allowed[0]?.id ?? '');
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
    }
    const { error } = await supabase.auth.signOut();
    if (error) {
      current.current = true;
      if (wipe) { setData(emptyData()); setLoaded(''); setMuts([]); setWs(''); setWorkspaces([]); }
      setNote('Sign-out failed. Reconnect and retry before leaving this device.');
    }
  }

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
    <main className="shell">
      <header className="top">
        {agendaEnabled ? <button className="brand home" aria-pressed={tab==='agenda'} onClick={()=>navigate('agenda')}>
          <Owl/><span>Life OS</span>Today
        </button> : <div className="brand"><Owl/>Life OS</div>}
        <label className="switch"><Icon name="layers"/>
          <select aria-label="Workspace" value={ws} onChange={e => {if(tab==='finance') navigate(agendaEnabled?'agenda':'goals'); setWs(e.target.value)}}>
            {workspaces.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select><Icon name="down"/>
        </label>
        {import.meta.env.VITE_FINANCE==='true' && workspace?.kind==='personal' &&
          <button className="financeTab" aria-pressed={tab==='finance'} onClick={()=>navigate('finance')}>Money</button>}
        <span className={'sync'+(online?'':' offline')} title={online?'Online':'Offline'}>
          <Icon name="cloud"/><span>{online?'Online':'Offline'}</span>{pending>0 && <b>{pending} pending</b>}
        </span>
        <details className="profile menu">
          <summary aria-label="Account">{session.user.email?.[0].toUpperCase() ?? 'U'}</summary>
          <div className="pop">
            <small>{session.user.email}</small>
            <button onClick={()=>signOut(false)}>Sign out</button>
            <button className="danger" onClick={()=>confirm('Sign out and erase this account’s local data from this device?') && signOut(true)}>Sign out &amp; clear device</button>
          </div>
        </details>
        <nav aria-label="Main">
          {tabs.map(t=><button key={t} className={'tab-'+t} onClick={()=>navigate(t)} aria-pressed={tab===t}>
            {t==='gai'?<Owl/>:<Icon name={t}/>}{t==='goals'?'Goals':t==='tasks'?'Tasks':'Gai'}
          </button>)}
          {import.meta.env.VITE_MAIL_ENABLED === 'true' && <button onClick={()=>navigate('mail')} aria-pressed={tab==='mail'}>Gmail</button>}

        </nav>
      </header>
      <div className="content">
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

      {import.meta.env.VITE_CALENDAR_ENABLED === 'true' && workspace && (tab === 'agenda' || tab === 'gai') &&
        <GoogleCalendar key={'calendar-'+ws} workspace={ws} />}
      {tab==='finance' && import.meta.env.VITE_FINANCE==='true' && workspace?.kind==='personal' &&
        <Finance key={ws} ws={ws} uid={uid} />}
      {tab === 'mail' && workspace && <Mail key={ws} workspace={ws} />}
      {tab === 'gai' && workspace && <Gai key={ws} workspace={workspace} data={data} kv={kv} create={act.create} />}
      {tab === 'agenda' && agendaEnabled && workspace && loaded === ws &&
        <Agenda key={ws} homeVisit={homeVisit} uid={uid} workspace={workspace} data={data} act={act}
          log={(id, payload) => {
            if (wsRef.current !== ws) throw Error('Changed workspace');
            return engine.submit({entity:'habit_logs', kind:'create', entityId:id, workspaceId:ws, baseVersion:null, payload});
          }} />}
      {ws && loaded === ws && tab !== 'finance' && tab !== 'mail' && tab !== 'agenda' && tab !== 'gai' && (tab === 'goals' ? <GoalsView key={ws} data={data} act={act} /> : <TasksView key={ws} data={data} act={act} />)}
      </div>
      <footer>Life OS · build {__BUILD_ID__}</footer>
    </main>
  );
}
