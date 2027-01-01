import { planningZone, planningClock as time } from './lib/dates';
import { Commitments } from './Agenda';
import { agendaEnabled } from './lib/types';
import { useEffect, useState } from 'react';
import { focusSlot, type Preference, dailyPlan, localDay, schedule } from './lib/planner';
import type { Data } from './lib/types';

type Scope = { data: Data; workspace: string };
export function Planner({data,workspace,local}: Scope & {local?:Preference}) {
  const [now,setNow] = useState(Date.now);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = setInterval(tick,30000);
    document.addEventListener('visibilitychange',tick);
    return () => {clearInterval(timer); document.removeEventListener('visibilitychange',tick)};
  }, []);
  const today = localDay(0,new Date(now));
  const tasks = dailyPlan(data,workspace,today);
  const urgent = tasks.filter(t => t.due && t.due <= today).length;
  const first = tasks.find(t=>!t.due || t.due<=today);
  const zone = planningZone;
  const slot = agendaEnabled && first && focusSlot(data,workspace,now,zone,local);
  return <section className="panel planner" id="daily-plan">
    <h3>Daily plan · {today}</h3>
    <p>{urgent} due or overdue · {tasks.length} open</p>
    {first ? <div className="focus">
      <strong>Start with {first.title}</strong>
      <div>{first.due ? first.due<today?'Overdue':'Due today' : 'No due date'} · {first.priority} priority</div>
      {slot ? <p>Try {time(slot.start)} – {time(slot.end)}{local?' · '+local+' preference':''}</p> :
        agendaEnabled && <p>No free half-hour left {local?'in your '+local+' window':'before 21:00'}.</p>}
      {agendaEnabled && <small>Based on this workspace’s calendar in {zone}. No time has been booked.</small>}
    </div> : <p>{tasks.length?'Only future tasks remain.':'No open tasks. Add one above to get started.'}</p>}
    {agendaEnabled && <Commitments data={data} workspace={workspace} day={today} now={now} />}
    <ol style={{paddingLeft:22}}>
      {tasks.slice(0,Math.max(3,urgent)).filter(t=>t!==first).map(t =>
        <li key={t.id} style={{marginBottom:8}}>{t.title}<br/>
          <small>{t.priority} · {t.due ? t.due < today ? 'Overdue ' + t.due : t.due === today ? 'Today' : t.due : 'No date'}</small>
        </li>)}
    </ol>
    {tasks.length > Math.max(3,urgent) && <small>See Tasks for the rest.</small>}
  </section>;
}

export function TaskPreview({data, workspace, title, submit, disabled,sourceProject}: Scope & {
  sourceProject?:string|null; title:string; submit:(payload:Record<string,unknown>)=>void; disabled:boolean;
}) {
  const [initial] = useState(() => sourceProject===undefined?schedule(title):{title,due:''});
  const [name,setName] = useState(initial.title);
  const [due,setDue] = useState(initial.due);
  const [priority,setPriority] = useState('Medium');
  const [project,setProject] = useState(sourceProject??'');
  const projects = data.projects.filter(p => p.workspace_id === workspace && p.status === 'active');
  const goal = (id:string|null) => data.goals.find(g => g.workspace_id === workspace && g.id === id)?.title;
  const stale = !!project && !projects.some(p => p.id === project);
  return <form style={{display:'grid',gap:10,marginBottom:8}} onSubmit={e => {
    e.preventDefault();
    if (!stale && !disabled && name.trim()) submit({title:name.trim(),priority,
      ...(due ? {due} : {}), ...(project ? {project_id:project} : {})});
  }}>
    <input aria-label="Task title" maxLength={160} value={name} onChange={e => setName(e.target.value)} />
    <label>Due <input type="date" value={due} onChange={e => setDue(e.target.value)} /></label>
    <label>Priority <select value={priority} onChange={e => setPriority(e.target.value)}>
      {['High','Medium','Low'].map(p => <option key={p}>{p}</option>)}
    </select></label>
    <select aria-label="Goal and project" style={{width:'100%',minWidth:0}} value={project} onChange={e => setProject(e.target.value)}>
      <option value="">No project</option>
      {stale && <option value={project} disabled>Project unavailable</option>}
      {projects.map(p => <option value={p.id} key={p.id}>{goal(p.goal_id) ?? 'No goal'} / {p.title}</option>)}
    </select>
    <button disabled={disabled || stale || !name.trim()}>Confirm creation</button>
  </form>;
}
