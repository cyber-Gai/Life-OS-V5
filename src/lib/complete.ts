import type {Task} from './types';

export function completion(input:string) {
  const s=input.trim().toLowerCase().replace(/[.!?]+$/,'').replace(/\s+/g,' ')
    .replace(/^(?:can you |could you |would you )?(?:please )?/,'');
  const match=/^(check(?: off)?|mark|finish|complete|tick(?: off)?) (.+)$/.exec(s);
  if(!match) return;
  const target=match[2].replace(/ (?:as )?(?:done|complete|completed|finished)$/,'');
  if(match[1]==='check' && target===match[2]) return {kind:'clarify'} as const;
  const bulk=target.replace(/^(?:all )?(?:my |the )?/,'');
  if(/^(tasks (?:due |for )?today|today['’]?s tasks)$/.test(bulk)) return {kind:'today'} as const;
  if(/^overdue tasks$/.test(bulk)) return {kind:'overdue'} as const;
  if(/^(all |every )|\btasks\b|\bworkspaces?\b/.test(target)) return {kind:'clarify'} as const;
  return {kind:'title',title:target.replace(/^(?:the |my )?task[: ]+/, '').replace(/^"(.+)"$/,'$1')} as const;
}

export function matches(intent:NonNullable<ReturnType<typeof completion>>,tasks:Task[],ws:string,day:string) {
  return tasks.filter(t=>t.workspace_id===ws && !t.done && (
    intent.kind==='today' ? t.due===day :
    intent.kind==='overdue' ? !!t.due && t.due<day :
    intent.kind==='title' && t.title.trim().toLowerCase().replace(/\s+/g,' ')===intent.title
  ));
}

export function unchanged(row:Task, tasks:Task[], ws:string) {
  return row.workspace_id===ws && row.version>0 && tasks.some(t=>
    t.workspace_id===ws && t.id===row.id && !t.done && t.version===row.version &&
    t.title===row.title && t.due===row.due && t.project_id===row.project_id && t.priority===row.priority);
}
