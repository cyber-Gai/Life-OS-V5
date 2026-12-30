import { Commitments } from './Agenda';
import { agendaEnabled } from './lib/types';
import { useEffect, useState } from 'react';
import { dailyPlan, localDay, schedule } from './lib/planner';
import type { Data } from './lib/types';

type Scope = { data: Data; workspace: string };
export function Planner({data,workspace}: Scope) {
  const [today, setToday] = useState(localDay());
  useEffect(() => {
    const timer = setInterval(() => setToday(localDay()), 30000);
    return () => clearInterval(timer);
  }, []);
  const tasks = dailyPlan(data,workspace,today);
  const urgent = tasks.filter(t => t.due && t.due <= today).length;
  return <section style={{border:'1px solid #d8dded', padding:12, borderRadius:12, margin:'12px 0'}}>
    <strong>Daily plan · {today}</strong>
    <p>{urgent} due or overdue · {tasks.length} open · latest device view</p>
    {agendaEnabled && <Commitments data={data} workspace={workspace} day={today} />}
    <ol style={{paddingLeft:22}}>
      {tasks.slice(0,Math.max(3,urgent)).map(t =>
        <li key={t.id} style={{marginBottom:8}}>{t.title}<br/>
          <small>{t.priority} · {t.due ? t.due < today ? 'Overdue ' + t.due : t.due === today ? 'Today' : t.due : 'No date'}</small>
        </li>)}
    </ol>
    {tasks.length > Math.max(3,urgent) && <small>See Tasks for the rest.</small>}
  </section>;
}

export function TaskPreview({data, workspace, title, submit, disabled}: Scope & {
  title:string; submit:(payload:Record<string,unknown>)=>void; disabled:boolean;
}) {
  const [initial] = useState(() => schedule(title));
  const [name,setName] = useState(initial.title);
  const [due,setDue] = useState(initial.due);
  const [priority,setPriority] = useState('Medium');
  const [project,setProject] = useState('');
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
