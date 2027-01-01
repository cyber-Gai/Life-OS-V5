import {Across} from './Across';
import type {AcrossProps} from './lib/across';
import { useEffect, useLayoutEffect, useState } from 'react';
import { dayBounds, addDays, planningStart, planningZone, planningClock as clock } from './lib/dates';
import { dailyPlan, localDay } from './lib/planner';
import { currentStreak, doneDays, habitLogId, isDue, weekdaysLabel } from './lib/habits';
import { buildExport, serializeExport, EXPORT_TABLES } from './lib/export';
import { expandAll } from './lib/recurrence';
import { findOverlaps } from './lib/overlap';
import type { Data, Workspace } from './lib/types';
import { Check, type Actions } from './views';

import type { KV } from './lib/kv';
import { Owl, Icon } from './marks';
import { goalStats } from './lib/progress';
import './today.css';

export function Commitments({data,workspace,day,empty,now}: {now?:number;empty?:string;data:Data;workspace:string;day:string}) {
  const events = data.events.filter(e => e.workspace_id === workspace);
  const occurrences = expandAll(events,...dayBounds(day,planningZone));
  const next = now && occurrences.find(o=>!o.allDay && o.end>now);
  const conflicts = new Set(findOverlaps(occurrences).flatMap(pair => [pair.a,pair.b]));
  return <div className="events">
    {!occurrences.length && empty && <p>{empty}</p>}
    {occurrences.map(o => <p key={o.eventId + '/' + o.index}>
      <b>{o===next && now && (o.start<=now?'Now · ':'Next · ')}{o.allDay ? 'All day' : clock(o.start) + ' – ' + clock(o.end)}</b>{' '}
      {events.find(e => e.id === o.eventId)?.title}
      {conflicts.has(o) && <strong style={{color:'#b54708'}}> · Overlap</strong>}
    </p>)}
  </div>;
}

function download(uid:string, workspace:Workspace, data:Data) {
  const tables = Object.fromEntries(EXPORT_TABLES.map(key =>
    [key, data[key].filter(row => row.workspace_id === workspace.id)]));
  const file = buildExport({userId:uid, exportedAt:new Date().toISOString(), workspaces:[{workspace,tables}]});
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([serializeExport(file)],{type:'application/json'}));
  link.download = 'life-os-' + localDay() + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

type Props = AcrossProps & { talk:()=>void; context?:KV; homeVisit:number; uid:string; workspace:Workspace; data:Data; act:Actions;
  log:(id:string,payload:Record<string,unknown>)=>Promise<unknown> };

export function Agenda({owned,visit,talk,context,homeVisit,uid,workspace,data,act,log}:Props) {
  const [now,setNow] = useState(Date.now);
  const today = localDay(0,new Date(now));
  const [picked,pick] = useState('');
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState('');
  useEffect(() => {
    const refresh = () => setNow(Date.now());
    const timer = setInterval(refresh,30000);
    document.addEventListener('visibilitychange',refresh);
    return () => {clearInterval(timer); document.removeEventListener('visibilitychange',refresh)};
  },[]);
  useLayoutEffect(()=>{pick('');setNow(Date.now());setNotice('')},[homeVisit]);
  const day = picked || today;
  const current = day===today;
  const setDay = (d:string) => {
    if (d >= '2000-01-01' && d <= '2099-12-31') {pick(d===today?'':d);setNotice('')}
  };
  const habits = data.habits.filter(h => h.workspace_id === workspace.id && h.active);
  const due = habits.filter(h=>isDue(h,day));
  const logs = data.habit_logs.filter(l => l.workspace_id === workspace.id);
  const ticks = due.filter(h=>logs.some(l=>l.habit_id===h.id && l.day===day && l.done)).length;
  const plan = dailyPlan(data,workspace.id,day);
  const scheduled = plan.filter(t=>t.due===day || (current && t.due && t.due<day));
  const suggestions = current ? plan.filter(t=>!t.due).slice(0,3) : [];
  const finished = data.tasks.filter(t=>t.workspace_id===workspace.id && t.done && t.due===day);
  const total = scheduled.length + finished.length + due.length;
  const count = ticks + finished.length;
  const goals = data.goals.filter(g=>g.workspace_id===workspace.id && g.status==='active');
  const [allowed,allow] = useState(false);
  useEffect(()=>{
    let seq=0;
    const check=()=> {
      const ticket=++seq;
      allow(false);
      if(context && !document.hidden) void context.get<string[]>('gai:context:excluded')
        .then(ids=>{if(ticket===seq) allow(!ids || (Array.isArray(ids) && !ids.includes(workspace.id)))})
        .catch(()=>{});
    };
    check();
    document.addEventListener('visibilitychange',check);
    return ()=>{seq++;document.removeEventListener('visibilitychange',check)};
  },[context,workspace.id,homeVisit]);
  const focus=scheduled[0]??suggestions[0];
  const project=data.projects.find(p=>p.workspace_id===workspace.id && p.id===focus?.project_id && p.status==='active');
  const goal=goals.find(g=>g.id===project?.goal_id);
  const habit=due.find(h=>!logs.some(l=>l.habit_id===h.id && l.day===day && l.done));
  const brief=current && context && allowed;
  const clash=brief && findOverlaps(expandAll(data.events.filter(e=>e.workspace_id===workspace.id),
    ...dayBounds(day,planningZone))).find(({a,b})=>Math.min(a.end,b.end)>now);
  const jump=(id:string)=> {
    const panel=document.getElementById(id);
    panel?.focus({preventScroll:true});
    panel?.scrollIntoView({block:'start'});
  };
  const row = {display:'flex',flexWrap:'wrap' as const,gap:8,alignItems:'center',margin:'12px 0'};
  async function run(fn:()=>Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setNotice('');
    try { await fn(); setNotice('Queued for sync.'); }
    catch { setNotice('Change unconfirmed. Check this workspace before retrying.'); }
    finally { setBusy(false); }
  }
  return <section className="today">
    <div className="heading">
      <h1>{current?'Today':'Agenda'}</h1>
      <div className="dates">
        <button aria-label="Previous day" disabled={day==='2000-01-01'} onClick={()=>setDay(addDays(day,-1))}>‹</button>
        <input aria-label="Agenda day" type="date" min="2000-01-01" max="2099-12-31" value={day} onChange={e=>setDay(e.target.value)}/>
        <button aria-label="Next day" disabled={day==='2099-12-31'} onClick={()=>setDay(addDays(day,1))}>›</button>
      </div>
    </div>
    <div className="hero">
      <h2>{new Date(day+'T12:00').toLocaleDateString('en-GB',{weekday:'long',month:'long',day:'numeric'})}</h2>
      <div className="meta">{scheduled.length} open {scheduled.length===1?"task":"tasks"} · Habits {ticks}/{due.length}</div>
      {total>0 ? <div className="meter"><progress aria-label="Daily progress" value={count} max={total}/>{count} of {total} done</div> : <small>No tasks or habits scheduled.</small>}
    </div>
    {brief && <aside className="brief" aria-label="Gai daily brief">
      <strong><Owl/> Gai · {workspace.name}</strong>
      <small>Ghana time · Local view may be out of date</small>
      {focus ? <p>My pick: <b>{focus.title}</b> · {focus.due ? focus.due<day?'overdue':'due today':'undated'} · {focus.priority} priority
        {project && <small>{goal && goal.title+' › '}{project.title}</small>}</p>
        : <p>{habit?'One small win to try':'No focus task from this snapshot. Pick a priority below.'}</p>}
      {clash && <p>Plans overlap at {clock(Math.max(clash.a.start,clash.b.start,Date.parse(day)))}. Check both before committing.</p>}
      <div>
        <button className="primary" onClick={talk}>Talk to Gai</button>
        {clash && <button onClick={()=>jump('schedule')}>Review overlap</button>}
        {focus && <button onClick={()=>jump('priorities')}>Review tasks</button>}
        {habit && <button onClick={()=>jump('routines')}>Check habit · {habit.title}</button>}
      </div>
    <Across compact owned={owned} visit={visit} kv={context} active={workspace.id} data={data}/>
    </aside>}
    <form key={day} className="add capture" onSubmit={e=>{
      e.preventDefault();
      const form=e.currentTarget;
      const title=String(new FormData(form).get('title')).trim();
      if(title) void run(async()=>{await act.create('tasks',{title,due:day,priority:'Medium'});form.reset()});
    }}>
      <input name="title" aria-label="Quick capture" placeholder={current?'Add a task for today':'Add a task for this day'} maxLength={160} required/>
      <button className="primary" disabled={busy}><Icon name="plus"/>Add task</button>
    </form>
    <div role="status">{notice}</div>
    <div className="daygrid">
    <div>
    <section className="panel list">
      <h3 tabIndex={-1} id="priorities"><Icon name="tasks"/>Tasks</h3>
      {!scheduled.length && <p>No open tasks {current?'due today':'for this date'}.</p>}
      {scheduled.map(t=><div className="line" key={t.id}>
        <Check row={t} entity="tasks" act={act}/>
        <small className={t.priority==='High'||(t.due && t.due<day)?'urgent':''}>{(t.due && t.due<day)?'Overdue · ':''}{t.priority}</small>
      </div>)}
      {!!suggestions.length && <><h4>Without a due date</h4>{suggestions.map(t=>
        <div className="line" key={t.id}><Check row={t} entity="tasks" act={act}/>
        <button className="link" aria-label={'Schedule today: '+t.title} onClick={()=>act.update('tasks',t,{due:day})}>Today</button></div>)}</>}
      {!!finished.length && <details><summary>Completed · {finished.length}</summary>
        {finished.map(t=><Check key={t.id} row={t} entity="tasks" act={act}/>)}</details>}
    </section>
    <section className="panel list">
    <h3 tabIndex={-1} id="routines"><Icon name="flag"/>Habits <small>{ticks} / {due.length}</small></h3>
    {!due.length && <p>No habits scheduled for this day.</p>}
    {due.map(h => {
      const entry = logs.find(l => l.habit_id === h.id && l.day === day);

      return <div key={h.id} className="habit">
        <label className="check"><input type="checkbox" checked={!!entry?.done} disabled={busy || day > today || day < '2000-01-01'}
          onChange={() => void run(async () => {
            if (entry) return act.update('habit_logs',entry,{done:!entry.done});
            return log(await habitLogId(h.id,day),{habit_id:h.id,day,done:true});
          })} /> {h.title}</label>
        <small>{weekdaysLabel(h.weekdays)} · Current streak {currentStreak(h,doneDays(logs,h.id),today)}</small>
      </div>;
    })}
    <details><summary>Manage habits</summary>
    {habits.map(h=><div key={h.id} style={row}>{h.title} · {weekdaysLabel(h.weekdays)}
        <button disabled={busy} onClick={() => {
          if (confirm('Archive this habit and keep its log?')) void run(() => act.update('habits',h,{active:false}));
        }}>Archive</button>
    </div>)}
    <form style={row} onSubmit={e => {
      e.preventDefault();
      const form = e.currentTarget;
      const fields = new FormData(form);
      const title = String(fields.get('title')).trim();
      const weekdays = String(fields.get('days')).split('').map(Number);
      if (title) void run(async () => { await act.create('habits',{title,weekdays}); form.reset(); });
    }}>
      <input required aria-label="Habit name" placeholder="Habit name" name="title" maxLength={160} />
      <select aria-label="Schedule" name="days"><option value="0123456">Every day</option>
        <option value="12345">Weekdays</option><option value="06">Weekends</option></select>
      <button disabled={busy}>Add habit</button>
    </form>
    </details></section></div>
    <div><section className="panel list">
    <h3 tabIndex={-1} id="schedule"><Icon name="date"/>Calendar</h3><small>{planningZone} · GMT</small>
    <Commitments data={data} workspace={workspace.id} day={day} now={current?now:undefined} empty="No events planned." />
    <details key={day}><summary>New event</summary>
    <form style={row} onSubmit={e => {
      e.preventDefault();
      const form = e.currentTarget;
      const fields = new FormData(form);
      const title = String(fields.get('title')).trim();
      const time = String(fields.get('time'));
      const start = planningStart(day,time);
      if (!title || !start) {
        setNotice('Check the title and Ghana start time.'); return;
      }
      const end = new Date(+start + Number(fields.get('minutes')) * 60000);
      void run(async () => {
        await act.create('events',{title,starts_at:start.toISOString(),ends_at:end.toISOString(),
          timezone:planningZone,recurrence:fields.get('repeat') || null});
        form.reset();
      });
    }}>
      <input aria-label="Event name" required placeholder="Event name" name="title" maxLength={160} />
      <label>Start <input type="time" name="time" required defaultValue="09:00" /></label>
      <label>Minutes <input type="number" name="minutes" min="1" max="1440" required defaultValue="30" /></label>
      <select aria-label="Repeat" name="repeat"><option value="">Once</option>
        <option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option></select>
      <button disabled={busy}>Add event</button>
    </form>
    </details>
    <details><summary>Manage events</summary>
      {data.events.filter(e => e.workspace_id === workspace.id).map(e =>
        <p key={e.id}>{e.title} · {new Date(e.starts_at).toLocaleString('en-GB',{timeZone:planningZone})} · {e.recurrence ?? 'Once'}{' '}
          <button disabled={busy} onClick={() => {
            if (confirm('Remove this event and all its repeats?')) void run(() => act.remove('events',e));
          }}>Remove</button></p>)}
    </details>
    </section>
    {!!goals.length && <section className="panel list"><h3><Icon name="goals"/>Active goals</h3>
      {goals.map(g=><div className="line" key={g.id}>{g.title}<small>{goalStats(g,data.projects,data.tasks).pct ?? 0}%</small></div>)}
    </section>}
    </div></div>
    <details><summary>Export workspace</summary>
    <p>Download this workspace’s device snapshot, including pending changes. Excludes Gai history and memory. Keep this unencrypted file private.</p>
    <button onClick={() => download(uid,workspace,data)}>Download workspace JSON</button></details>
  </section>;
}
