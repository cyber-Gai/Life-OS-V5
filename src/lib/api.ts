import type { SupabaseClient } from '@supabase/supabase-js';
import type { KV } from './kv';
import { ENTITIES, emptyData, type Data, type Entity, type Workspace } from './types';

const COLUMNS: Record<Entity, string> = {
  habits: 'id,workspace_id,version,title,weekdays,active,created_at',
  habit_logs: 'id,workspace_id,version,habit_id,day,done',
  events: 'id,workspace_id,version,title,description,starts_at,ends_at,timezone,all_day,recurrence,recurrence_until',
  tasks: 'id,workspace_id,version,title,priority,due,done,project_id,milestone_id',
  goals: 'id,workspace_id,version,title,description,status,target_date',
  projects: 'id,workspace_id,version,title,goal_id,status,target_date',
  milestones: 'id,workspace_id,version,title,project_id,due,done',
};
const overview:Record<Entity,string>={
 tasks:'title,priority,due,done,project_id',goals:'title,status,target_date',projects:'goal_id,status',
 milestones:'title,due,done',events:'starts_at,ends_at,timezone,all_day,recurrence,recurrence_until',
 habits:'title,weekdays,active',habit_logs:'habit_id,day,done'
};
export async function fetchAll(supabase: SupabaseClient, ws: string,view?:{signal:AbortSignal;day:string}): Promise<Data> {
  const parts = await Promise.all(ENTITIES.map(async e => {
    const rows: {id:string; workspace_id:string}[] = [];
    const seen = new Set<string>();
    // Use the server's exact count because projects can configure a lower page cap.
    for (;;) {
      let query = supabase.from(e).select(view?'id,workspace_id,'+overview[e]:COLUMNS[e], { count:'exact' })
        .eq('workspace_id',ws).is('deleted_at',null)
        .order('created_at',{ascending:false}).order('id')
        .range(rows.length,rows.length + 499);
      if(view){
        if(e==='habit_logs')query=query.eq('day',view.day);
        if(e==='habits')query=query.eq('active',true);
        if(e==='goals')query=query.eq('status','active');
        if(e==='milestones')query=query.eq('done',false);
        query=query.abortSignal(view.signal);
      }
      const {data,error,count}=await query;
      if(error)throw error;
      const batch = (data ?? []) as unknown as typeof rows;
      for (const row of batch) {
        if (row.workspace_id !== ws || seen.has(row.id)) throw Error('Inconsistent workspace page');
        seen.add(row.id);
        rows.push(row);
      }
      if (count == null ? batch.length < 500 : rows.length === count) break;
      if (!batch.length || (count != null && rows.length > count)) throw Error('Incomplete workspace page');
    }
    return [e,rows] as const;
  }));
  return Object.assign(emptyData(), Object.fromEntries(parts));   // all-or-nothing: a partial fetch is never cached
}
export async function loadCache(kv: KV, ws: string): Promise<Data> {
  const out = emptyData();
  for (const e of ENTITIES) (out as any)[e] = (await kv.get<any[]>(`data:${ws}:${e}`)) ?? [];
  return out;
}
export async function saveCache(kv: KV, ws: string, d: Data) { for (const e of ENTITIES) await kv.set(`data:${ws}:${e}`, d[e]); }
export const loadWorkspaces = async (kv: KV) => (await kv.get<Workspace[]>('workspaces')) ?? [];
export const saveWorkspaces = (kv: KV, w: Workspace[]) => kv.set('workspaces', w);
