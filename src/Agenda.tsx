import { useState } from 'react';
import { dayBounds, addDays } from './lib/dates';
import { localDay } from './lib/planner';
import { currentStreak, doneDays, habitLogId, isDue, weekdaysLabel } from './lib/habits';
import { buildExport, serializeExport, EXPORT_TABLES } from './lib/export';
import { expandAll } from './lib/recurrence';
import { findOverlaps } from './lib/overlap';
import type { Data, Workspace } from './lib/types';
import type { Actions } from './views';

const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const clock = (ms:number) => new Date(ms).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'});

export function Commitments({data,workspace,day}: {data:Data;workspace:string;day:string}) {
  const events = data.events.filter(e => e.workspace_id === workspace);
  const occurrences = expandAll(events,...dayBounds(day,zone()));
  const conflicts = new Set(findOverlaps(occurrences).flatMap(pair => [pair.a,pair.b]));
  return <div>
    {occurrences.map(o => <p key={o.eventId + '/' + o.index}>
      <b>{o.allDay ? 'All day' : clock(o.start) + ' – ' + clock(o.end)}</b>{' '}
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

type Props = { uid:string; workspace:Workspace; data:Data; act:Actions;
  log:(id:string,payload:Record<string,unknown>)=>Promise<unknown> };

export function Agenda({uid,workspace,data,act,log}:Props) {
  const [day,setDay] = useState(localDay());
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState('');
  const today = localDay();
  const habits = data.habits.filter(h => h.workspace_id === workspace.id && h.active);
  const logs = data.habit_logs.filter(l => l.workspace_id === workspace.id);
  const row = {display:'flex',flexWrap:'wrap' as const,gap:8,alignItems:'center',margin:'12px 0'};
  async function run(fn:()=>Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setNotice('');
    try { await fn(); setNotice('Queued for sync.'); }
    catch { setNotice('Change unconfirmed. Check this workspace before retrying.'); }
    finally { setBusy(false); }
  }
  return <section style={{overflowWrap:'anywhere'}}>
    <h2>Agenda · {workspace.name}</h2>
    <div style={row}>
      <button onClick={() => setDay(addDays(day,-1))}>Previous</button>
      <input aria-label="Agenda day" type="date" value={day} onChange={e => e.target.value && setDay(e.target.value)} />
      <button onClick={() => setDay(addDays(day,1))}>Next day</button>
      <button onClick={() => setDay(localDay())}>Today</button>
    </div>
    <p aria-live="polite">{notice}</p>
    <h3>Habits</h3>
    {habits.map(h => {
      const entry = logs.find(l => l.habit_id === h.id && l.day === day);
      const due = isDue(h,day);
      return <div key={h.id} style={row}>
        <label><input type="checkbox" checked={!!entry?.done} disabled={busy || !due || day > today || day < '2000-01-01'}
          onChange={() => void run(async () => {
            if (entry) return act.update('habit_logs',entry,{done:!entry.done});
            return log(await habitLogId(h.id,day),{habit_id:h.id,day,done:true});
          })} /> {h.title}</label>
        <small>{weekdaysLabel(h.weekdays)} · Current streak {currentStreak(h,doneDays(logs,h.id),today)}</small>
        <button disabled={busy} onClick={() => {
          if (confirm('Archive this habit and keep its log?')) void run(() => act.update('habits',h,{active:false}));
        }}>Archive</button>
      </div>;
    })}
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
    <h3>Events · {zone()}</h3>
    <Commitments data={data} workspace={workspace.id} day={day} />
    <form style={row} onSubmit={e => {
      e.preventDefault();
      const form = e.currentTarget;
      const fields = new FormData(form);
      const title = String(fields.get('title')).trim();
      const time = String(fields.get('time'));
      const start = new Date(day + 'T' + time);
      if (!title || !Number.isFinite(+start) || start.getHours() !== +time.slice(0,2)) {
        setNotice('Check the title and local start time.'); return;
      }
      const end = new Date(+start + Number(fields.get('minutes')) * 60000);
      void run(async () => {
        await act.create('events',{title,starts_at:start.toISOString(),ends_at:end.toISOString(),
          timezone:zone(),recurrence:fields.get('repeat') || null});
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
    <details><summary>Manage events</summary>
      {data.events.filter(e => e.workspace_id === workspace.id).map(e =>
        <p key={e.id}>{e.title} · {new Date(e.starts_at).toLocaleString()} · {e.recurrence ?? 'Once'}{' '}
          <button disabled={busy} onClick={() => {
            if (confirm('Remove this event and all its repeats?')) void run(() => act.remove('events',e));
          }}>Remove</button></p>)}
    </details>
    <hr/>
    <p>Download this workspace’s device snapshot, including pending changes. Excludes Gai history and memory. Keep this unencrypted file private.</p>
    <button onClick={() => download(uid,workspace,data)}>Download workspace JSON</button>
  </section>;
}
