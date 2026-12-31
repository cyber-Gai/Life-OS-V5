// Runs the REAL migrations (0001 then 0002) in an in-process Postgres and attacks them as different roles/users.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';

const dir = new URL('file://' + process.cwd() + '/supabase/migrations/');
const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const op = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const tid = (n: number) => `20000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

let db: PGlite;
let wsA: string, wsB: string;

// Emulates what Supabase provides: roles, auth.uid(), and its permissive default grants (so our REVOKEs are actually tested).
const prelude = `
  create role service_role nologin; create role anon nologin; create role authenticated nologin;
  create schema auth; create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth, public to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on sequences to anon, authenticated;
  alter default privileges in schema public grant execute on functions to anon, authenticated;
  insert into auth.users(id) values ('${A}'), ('${B}');
`;

async function as<T>(uid: string | null, fn: () => Promise<T>): Promise<T> {
  await db.exec(`set role ${uid ? 'authenticated' : 'anon'}`);
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid ?? '']);
  try { return await fn(); } finally { await db.exec('reset role'); await db.query(`select set_config('request.jwt.claim.sub','',false)`); }
}
const mutate = async (uid: string, n: number, kind: string, task: string, ws: string, base: number | null, payload: object = {}) =>
  as(uid, async () => (await db.query<{ r: any }>(
    `select public.apply_task_mutation($1::uuid,$2,$3::uuid,$4::uuid,$5::int,$6::jsonb) as r`,
    [op(n), kind, task, ws, base, JSON.stringify(payload)])).rows[0].r);
const rows = async (uid: string | null, sql: string) => as(uid, async () => (await db.query<any>(sql)).rows);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(prelude);
  for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) {
    // gen_random_uuid() is core in PG13+; the pgcrypto extension line is only needed on Supabase.
    await db.exec(readFileSync(new URL(f, dir), 'utf8').replace(/create extension[^;]*;/gi, ''));
  }
  await as(A, () => db.query('select * from public.ensure_default_workspaces()'));
  await as(B, () => db.query('select * from public.ensure_default_workspaces()'));
  wsA = (await rows(A, `select id from public.workspaces where kind='personal'`))[0].id;
  wsB = (await rows(B, `select id from public.workspaces where kind='personal'`))[0].id;
});

describe('bootstrap', () => {
  it('creates exactly four default workspaces per user and is idempotent', async () => {
    await as(A, () => db.query('select * from public.ensure_default_workspaces()'));
    const r = await rows(A, `select kind from public.workspaces order by kind`);
    expect(r.map(x => x.kind)).toEqual(['academic', 'mubah', 'personal', 'professional']);
  });
  it('a database-level unique index blocks duplicate defaults', async () => {
    await expect(db.query(`insert into public.workspaces(name,kind,owner_id,is_default) values ('x','personal','${A}',true)`)).rejects.toThrow();
  });
});

describe('isolation', () => {
  it('anon has no access to anything', async () => {
    for (const t of ['tasks', 'workspaces', 'memberships', 'audit_log', 'applied_ops'])
      await expect(rows(null, `select * from public.${t}`)).rejects.toThrow(/permission denied/);
    await expect(as(null, () => db.query(`select public.apply_task_mutation('${op(900)}','create','${tid(900)}','${wsA}',null,'{}')`))).rejects.toThrow(/permission denied/);
  });
  it("user B cannot see user A's workspaces, tasks or audit rows", async () => {
    expect((await mutate(A, 1, 'create', tid(1), wsA, null, { title: 'A secret' })).status).toBe('applied');
    expect(await rows(B, `select * from public.tasks`)).toHaveLength(0);
    expect(await rows(B, `select id from public.workspaces where owner_id='${A}'`)).toHaveLength(0);
    expect(await rows(B, `select * from public.audit_log where workspace_id='${wsA}'`)).toHaveLength(0);
  });
  it("user B cannot create into A's workspace (RLS), nor touch A's task", async () => {
    await expect(mutate(B, 2, 'create', tid(2), wsA, null, { title: 'planted' })).rejects.toThrow(/row-level security/);
    expect((await mutate(B, 3, 'toggle', tid(1), wsA, 1, { done: true })).status).toBe('rejected');
    expect((await mutate(B, 4, 'delete', tid(1), wsA, 1)).status).toBe('rejected');
    expect((await rows(A, `select done, version from public.tasks where id='${tid(1)}'`))[0]).toEqual({ done: false, version: 1 });
  });
  it("B cannot hijack A's task id by creating it in B's own workspace", async () => {
    expect((await mutate(B, 5, 'create', tid(1), wsB, null, { title: 'hijack' })).status).toBe('rejected');
    expect((await rows(A, `select title from public.tasks where id='${tid(1)}'`))[0].title).toBe('A secret');
  });
  it('a viewer can read but not write', async () => {
    await db.exec(`insert into public.memberships(workspace_id,user_id,role) values ('${wsA}','${B}','viewer')`);
    expect(await rows(B, `select id from public.tasks where workspace_id='${wsA}'`)).toHaveLength(1);
    await expect(mutate(B, 6, 'create', tid(6), wsA, null, { title: 'nope' })).rejects.toThrow(/row-level security/);
    expect((await mutate(B, 7, 'toggle', tid(1), wsA, 1, { done: true })).status).toBe('rejected');
    await db.exec(`update public.memberships set role='editor' where workspace_id='${wsA}' and user_id='${B}'`);
    expect((await mutate(B, 8, 'create', tid(8), wsA, null, { title: 'shared edit' })).status).toBe('applied');
    await db.exec(`delete from public.memberships where workspace_id='${wsA}' and user_id='${B}'`);
    expect(await rows(B, `select id from public.tasks where workspace_id='${wsA}'`)).toHaveLength(0);
  });
});

describe('least privilege (direct table access)', () => {
  it('clients cannot set server-owned columns on insert', async () => {
    await expect(as(A, () => db.query(`insert into public.tasks(id,workspace_id,title,version) values ('${tid(50)}','${wsA}','x',999)`))).rejects.toThrow(/permission denied/);
    await expect(as(A, () => db.query(`insert into public.tasks(id,workspace_id,title,created_by) values ('${tid(51)}','${wsA}','x','${B}')`))).rejects.toThrow(/permission denied/);
  });
  it('clients cannot rewrite version, completed_at, created_by, workspace_id', async () => {
    for (const col of ["version=1", "completed_at=now()", `created_by='${B}'`, `workspace_id='${wsB}'`])
      await expect(as(A, () => db.query(`update public.tasks set ${col} where id='${tid(1)}'`))).rejects.toThrow(/permission denied/);
  });
  it('clients cannot DELETE, and cannot write workspaces/memberships/audit/ledger directly', async () => {
    await expect(as(A, () => db.query(`delete from public.tasks where id='${tid(1)}'`))).rejects.toThrow(/permission denied/);
    await expect(as(A, () => db.query(`update public.workspaces set name='pwn'`))).rejects.toThrow(/permission denied/);
    await expect(as(A, () => db.query(`insert into public.memberships(workspace_id,user_id,role) values ('${wsB}','${A}','owner')`))).rejects.toThrow(/permission denied/);
    await expect(as(A, () => db.query(`insert into public.audit_log(workspace_id,table_name,row_id,action) values ('${wsA}','tasks','${tid(1)}','x')`))).rejects.toThrow(/permission denied/);
    await expect(as(A, () => db.query(`update public.applied_ops set result='{}'`))).rejects.toThrow(/permission denied/);
  });
  it('even a privileged role cannot edit or delete the audit log', async () => {
    await expect(db.query(`update public.audit_log set action='forged'`)).rejects.toThrow(/append-only/);
    await expect(db.query(`delete from public.audit_log`)).rejects.toThrow(/append-only/);
    await expect(db.query(`truncate public.audit_log`)).rejects.toThrow(/append-only/);
  });
  it('a direct (non-RPC) insert still gets server-owned values from the trigger', async () => {
    await as(A, () => db.query(`insert into public.tasks(id,workspace_id,title,done) values ('${tid(52)}','${wsA}','direct',true)`));
    const r = (await rows(A, `select version, created_by, completed_at is not null as c from public.tasks where id='${tid(52)}'`))[0];
    expect(r).toEqual({ version: 1, created_by: A, c: true });
  });
});

describe('apply_task_mutation', () => {
  it('replaying the same op id returns the original outcome and applies nothing twice', async () => {
    await mutate(A, 20, 'create', tid(20), wsA, null, { title: 'idem' });
    const first = await mutate(A, 21, 'toggle', tid(20), wsA, 1, { done: true });
    expect(first).toMatchObject({ status: 'applied', version: 2 });
    const again = await mutate(A, 21, 'toggle', tid(20), wsA, 1, { done: true });
    expect(again).toMatchObject({ status: 'applied', version: 2, replayed: true });
    expect((await rows(A, `select version from public.tasks where id='${tid(20)}'`))[0].version).toBe(2);
    expect(Number((await rows(A, `select count(*)::int as n from public.audit_log where row_id='${tid(20)}'`))[0].n)).toBe(2);
  });
  it('a replayed create with a fresh op id is a harmless no-op', async () => {
    expect(await mutate(A, 22, 'create', tid(20), wsA, null, { title: 'idem' })).toMatchObject({ status: 'applied', version: 2 });
    expect(Number((await rows(A, `select count(*)::int as n from public.tasks where id='${tid(20)}'`))[0].n)).toBe(1);
  });
  it('a stale base version is reported as a conflict with the server state, and nothing is overwritten', async () => {
    const r = await mutate(A, 23, 'toggle', tid(20), wsA, 1, { done: false });
    expect(r).toMatchObject({ status: 'conflict', server: { version: 2, done: true, deleted: false } });
    expect((await rows(A, `select done from public.tasks where id='${tid(20)}'`))[0].done).toBe(true);
  });
  it('a stale write whose outcome already holds converges silently', async () => {
    expect(await mutate(A, 24, 'toggle', tid(20), wsA, 1, { done: true })).toMatchObject({ status: 'applied', noop: true, version: 2 });
  });
  it('completed_at is server-controlled and follows done', async () => {
    const t = async () => (await rows(A, `select completed_at is not null as c from public.tasks where id='${tid(20)}'`))[0].c;
    expect(await t()).toBe(true);
    await mutate(A, 25, 'toggle', tid(20), wsA, 2, { done: false, completed_at: '1999-01-01' });
    expect(await t()).toBe(false);
  });
  it('delete is terminal: later edits conflict as "deleted", repeat deletes are no-ops', async () => {
    await mutate(A, 26, 'create', tid(26), wsA, null, { title: 'doomed' });
    expect(await mutate(A, 27, 'delete', tid(26), wsA, 1)).toMatchObject({ status: 'applied', version: 2 });
    expect(await mutate(A, 28, 'toggle', tid(26), wsA, 2, { done: true })).toMatchObject({ status: 'conflict', server: { deleted: true } });
    expect(await mutate(A, 29, 'delete', tid(26), wsA, 1)).toMatchObject({ status: 'applied', noop: true });
    await expect(as(A, () => db.query(`update public.tasks set title='zombie' where id='${tid(26)}'`))).rejects.toThrow(/deleted/);
  });
  it('bad input is rejected loudly, not stored', async () => {
    await expect(mutate(A, 30, 'toggle', tid(20), wsA, null, { done: true })).rejects.toThrow(/base_version/);
    await expect(mutate(A, 31, 'explode', tid(20), wsA, 1)).rejects.toThrow(/unknown mutation kind/);
    await expect(mutate(A, 32, 'create', tid(32), wsA, null, { title: 'x', priority: 'Urgent' })).rejects.toThrow(/check constraint/);
    await expect(mutate(A, 33, 'create', tid(33), wsA, null, { title: '' })).rejects.toThrow(/check constraint/);
  });
  it("one user's op ids are invisible to another", async () => {
    expect(await rows(B, `select 1 from public.applied_ops where user_id='${A}'`)).toHaveLength(0);
    expect((await rows(B, `select distinct user_id from public.applied_ops`)).every(r => r.user_id === B)).toBe(true);
  });
});

describe('upgrade path', () => {
  it('0002 applies cleanly on top of a database that already holds 0001 data (including racing duplicate workspaces)', async () => {
    const old = new PGlite(); await old.exec(prelude);
    const files = readdirSync(dir).filter(f => f.endsWith('.sql')).sort();
    await old.exec(readFileSync(new URL(files[0], dir), 'utf8').replace(/create extension[^;]*;/gi, ''));
    // data as 0001 would have produced it, incl. the double-bootstrap race it allowed
    await old.exec(`
      insert into public.workspaces(id,name,kind,owner_id) values
        ('30000000-0000-4000-8000-000000000001','Personal','personal','${A}'),
        ('30000000-0000-4000-8000-000000000002','Personal','personal','${A}');
      insert into public.memberships values ('30000000-0000-4000-8000-000000000001','${A}','owner');
      insert into public.tasks(id,workspace_id,title,created_by) values ('${tid(70)}','30000000-0000-4000-8000-000000000001','legacy','${A}');`);
    await old.exec(readFileSync(new URL(files[1], dir), 'utf8'));
    expect((await old.query<any>(`select count(*)::int n from public.tasks`)).rows[0].n).toBe(1);        // nothing lost
    expect((await old.query<any>(`select count(*)::int n from public.workspaces where is_default`)).rows[0].n).toBe(1); // exactly one default kept
    expect((await old.query<any>(`select count(*)::int n from public.workspaces`)).rows[0].n).toBe(2);   // duplicate preserved, not deleted
  });
});

describe('planning hierarchy + generic mutation', () => {
  const gm = (uid: string, n: number, entity: string, kind: string, id: string, ws: string, base: number | null, payload: object = {}) =>
    as(uid, async () => (await db.query<{ r: any }>(
      `select public.apply_mutation($1::uuid,$2,$3,$4::uuid,$5::uuid,$6::int,$7::jsonb) as r`,
      [op(n), entity, kind, id, ws, base, JSON.stringify(payload)])).rows[0].r);
  const gid = (n: number) => `40000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  let wsA2: string;
  beforeAll(async () => { wsA2 = (await rows(A, `select id from public.workspaces where kind='academic'`))[0].id; });

  it('creates goal -> project -> milestone -> task, all server-versioned and audited', async () => {
    expect(await gm(A, 100, 'goals', 'create', gid(1), wsA, null, { title: 'Pass GPPQE', target_date: '2026-12-15' })).toMatchObject({ status: 'applied', version: 1 });
    expect(await gm(A, 101, 'projects', 'create', gid(2), wsA, null, { title: 'Pharmacology revision', goal_id: gid(1) })).toMatchObject({ status: 'applied' });
    expect(await gm(A, 102, 'milestones', 'create', gid(3), wsA, null, { title: 'Finish CNS drugs', project_id: gid(2) })).toMatchObject({ status: 'applied' });
    expect(await gm(A, 103, 'tasks', 'create', gid(4), wsA, null, { title: 'Quiz: antiepileptics', project_id: gid(2), milestone_id: gid(3), priority: 'High' })).toMatchObject({ status: 'applied' });
    const t = (await rows(A, `select project_id, milestone_id, priority, version from public.tasks where id='${gid(4)}'`))[0];
    expect(t).toEqual({ project_id: gid(2), milestone_id: gid(3), priority: 'High', version: 1 });
    const audited = (await rows(A, `select distinct table_name from public.audit_log where row_id in ('${gid(1)}','${gid(2)}','${gid(3)}','${gid(4)}') order by 1`)).map(r => r.table_name);
    expect(audited).toEqual(['goals', 'milestones', 'projects', 'tasks']);
  });
  it('cross-workspace links are impossible (composite foreign keys), even with a valid id', async () => {
    await expect(gm(A, 110, 'projects', 'create', gid(10), wsA2, null, { title: 'x', goal_id: gid(1) })).rejects.toThrow(/foreign key/);
    await expect(gm(A, 111, 'tasks', 'create', gid(11), wsA2, null, { title: 'x', project_id: gid(2) })).rejects.toThrow(/foreign key/);
    await expect(gm(A, 112, 'milestones', 'create', gid(12), wsA2, null, { title: 'x', project_id: gid(2) })).rejects.toThrow(/foreign key/);
    await expect(gm(A, 113, 'tasks', 'update', gid(4), wsA, 1, { project_id: gid(99) })).rejects.toThrow(/foreign key/);
  });
  it("user B cannot read A's planning data, and cannot link B's rows to it", async () => {
    for (const t of ['goals', 'projects', 'milestones']) expect(await rows(B, `select 1 from public.${t}`)).toHaveLength(0);
    await expect(gm(B, 120, 'projects', 'create', gid(20), wsB, null, { title: 'x', goal_id: gid(1) })).rejects.toThrow(/foreign key/);
    await expect(gm(B, 121, 'goals', 'create', gid(21), wsA, null, { title: 'planted' })).rejects.toThrow(/row-level security/);
    expect((await gm(B, 122, 'goals', 'update', gid(1), wsA, 1, { title: 'hacked' })).status).toBe('rejected');
    expect((await gm(B, 123, 'goals', 'delete', gid(1), wsA, 1)).status).toBe('rejected');
    expect((await rows(A, `select title from public.goals where id='${gid(1)}'`))[0].title).toBe('Pass GPPQE');
  });
  it('only whitelisted fields are accepted; server-owned and structural fields are refused loudly', async () => {
    for (const bad of [{ version: 9 }, { workspace_id: wsB }, { created_by: B }, { deleted_at: '2020-01-01' }, { id: gid(77) }, { completed_at: '2020-01-01' }])
      await expect(gm(A, 130, 'goals', 'update', gid(1), wsA, 1, { title: 'ok', ...bad })).rejects.toThrow(/not allowed/);
    await expect(gm(A, 131, 'users', 'create', gid(78), wsA, null, {})).rejects.toThrow(/unknown entity/);
    await expect(gm(A, 132, 'tasks', 'update', gid(4), wsA, 1, 'x' as any)).rejects.toThrow();
  });
  it('update semantics: version bump, replay, conflict with server values, convergent no-op, terminal delete', async () => {
    expect(await gm(A, 140, 'goals', 'update', gid(1), wsA, 1, { status: 'paused' })).toMatchObject({ status: 'applied', version: 2 });
    expect(await gm(A, 140, 'goals', 'update', gid(1), wsA, 1, { status: 'paused' })).toMatchObject({ status: 'applied', version: 2, replayed: true });
    expect(await gm(A, 141, 'goals', 'update', gid(1), wsA, 1, { status: 'completed' })).toMatchObject({ status: 'conflict', server: { version: 2, deleted: false, fields: { status: 'paused' } } });
    expect(await gm(A, 142, 'goals', 'update', gid(1), wsA, 1, { status: 'paused' })).toMatchObject({ status: 'applied', noop: true });
    expect(await gm(A, 143, 'goals', 'update', gid(1), wsA, 2, { description: 'desc', status: 'active' })).toMatchObject({ status: 'applied', version: 3 });   // multi-field
    expect((await rows(A, `select status, description from public.goals where id='${gid(1)}'`))[0]).toEqual({ status: 'active', description: 'desc' });
    await gm(A, 144, 'goals', 'create', gid(5), wsA, null, { title: 'temp' });
    expect(await gm(A, 145, 'goals', 'delete', gid(5), wsA, 1)).toMatchObject({ status: 'applied', version: 2 });
    expect(await gm(A, 146, 'goals', 'update', gid(5), wsA, 2, { title: 'zombie' })).toMatchObject({ status: 'conflict', server: { deleted: true } });
  });
  it('task completion still works through the generic path and completed_at stays server-controlled', async () => {
    await gm(A, 150, 'tasks', 'update', gid(4), wsA, 1, { done: true });
    expect((await rows(A, `select done, completed_at is not null as c, version from public.tasks where id='${gid(4)}'`))[0]).toEqual({ done: true, c: true, version: 2 });
    await gm(A, 151, 'tasks', 'update', gid(4), wsA, 2, { done: false });
    expect((await rows(A, `select c from (select completed_at is not null as c from public.tasks where id='${gid(4)}') s`))[0].c).toBe(false);
  });
  it('clients cannot bypass the function with direct writes to the new tables', async () => {
    await expect(as(A, () => db.query(`insert into public.goals(id,workspace_id,title,version) values ('${gid(60)}','${wsA}','x',5)`))).rejects.toThrow(/permission denied/);
    await expect(as(A, () => db.query(`update public.projects set version = 1`))).rejects.toThrow(/permission denied/);
    await expect(as(A, () => db.query(`delete from public.milestones`))).rejects.toThrow(/permission denied/);
    await expect(rows(null, `select * from public.goals`)).rejects.toThrow(/permission denied/);
  });
  it('dropping the old task-only function is not required for safety: it is still locked to members', async () => {
    await expect(mutate(B, 160, 'create', tid(160), wsA, null, { title: 'x' })).rejects.toThrow(/row-level security/);
  });
});

it('restricts reservations to backend and enforces ownership, deduplication and shared daily caps', async () => {
  const reserve = async (actor: string, ws: string, n: number, limit = 3) =>
    (await db.query<{result:string}>('select public.reserve_gai($1,$2,$3,5,$4,10,15) as result',
      [actor, ws, op(n), limit])).rows[0].result;
  await expect(as(A, () => reserve(A, wsA, 1))).rejects.toThrow();
  await expect(as(A, () => db.query('select * from public.gai_reservations'))).rejects.toThrow();
  await db.exec('set role service_role');
  try {
    expect(await reserve(A, wsB, 1)).toBe('forbidden');
    expect(await reserve(A, wsA, 1)).toBe('reserved');
    expect(await reserve(A, wsA, 1)).toBe('duplicate');
    expect(await reserve(A, wsA, 2, 1)).toBe('limited');
    expect(await reserve(A, wsA, 2)).toBe('reserved');
    expect(await reserve(A, wsA, 3)).toBe('limited');
    expect(await reserve(B, wsB, 1)).toBe('reserved');
    expect(await reserve(B, wsB, 2)).toBe('limited');
  } finally { await db.exec('reset role'); }
});

it('isolates memory, fences concurrent edits and prevents resurrection after forget', async () => {
  const save = (user:string, ws:string, revision:string|null, note:string|null) => as(user, async () =>
    (await db.query<{rev:string}>('select public.save_gai_memory($1,$2,$3) rev',[ws,revision,note])).rows[0].rev);
  const first = await save(A, wsA, null, 'Prefer mornings');
  await expect(save(A,wsA,null,'Repeated')).rejects.toThrow();
  await expect(save(B,wsA,first,'Overwrite')).rejects.toThrow();
  await expect(save(A,wsB,null,'Foreign')).rejects.toThrow();
  await expect(as(B, () => db.query('delete from public.gai_memory'))).rejects.toThrow();
  expect(await rows(B,'select * from public.gai_memory')).toEqual([]);
  expect(await rows(A,'select note from public.gai_memory')).toEqual([{note:'Prefer mornings'}]);
  const second = await save(A,wsA,first,'Prefer evenings');
  await expect(save(A,wsA,first,null)).rejects.toThrow();
  await save(A,wsA,second,null);
  await expect(save(A,wsA,second,'Stale')).rejects.toThrow();
  await expect(save(A,wsA,null,'Stale create')).rejects.toThrow();
  expect(await rows(A,'select note from public.gai_memory')).toEqual([{note:null}]);
});

// ---------------------------------------------------------------- regressions (review findings 2 and 4)
describe('regression: milestone belongs to the task project', () => {
  const r = (n: number) => `70000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const ro = (n: number) => `71000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const call = (uid: string, n: number, entity: string, kind: string, id: string, ws: string, base: number | null, payload: object = {}) =>
    as(uid, async () => (await db.query<{ r: any }>(
      `select public.apply_mutation($1::uuid,$2,$3,$4::uuid,$5::uuid,$6::int,$7::jsonb) as r`,
      [ro(n), entity, kind, id, ws, base, JSON.stringify(payload)])).rows[0].r);
  // From the planning tests: project P1 = gid(2) (in goal 1), milestone M1 = gid(3) (in P1).
  const P1 = '40000000-0000-4000-8000-000000000002', M1 = '40000000-0000-4000-8000-000000000003';
  const P2 = r(1), M2 = r(2);
  let wsA_: string;

  beforeAll(async () => {
    wsA_ = (await rows(A, `select id from public.workspaces where kind='personal'`))[0].id;
    expect((await call(A, 1, 'projects', 'create', P2, wsA_, null, { title: 'Second project' })).status).toBe('applied');
    expect((await call(A, 2, 'milestones', 'create', M2, wsA_, null, { title: 'Milestone in P2', project_id: P2 })).status).toBe('applied');
  });

  it('a task cannot reference a milestone from a different project in the same workspace', async () => {
    await expect(call(A, 3, 'tasks', 'create', r(10), wsA_, null, { title: 'x', project_id: P1, milestone_id: M2 })).rejects.toThrow(/foreign key/);
    await expect(call(A, 4, 'tasks', 'create', r(11), wsA_, null, { title: 'x', project_id: P2, milestone_id: M1 })).rejects.toThrow(/foreign key/);
  });
  it('a task cannot have a milestone without a project', async () => {
    await expect(call(A, 5, 'tasks', 'create', r(12), wsA_, null, { title: 'x', milestone_id: M1 })).rejects.toThrow(/check constraint/);
  });
  it('a direct table write cannot bypass the composite key', async () => {
    await expect(as(A, () => db.query(`insert into public.tasks(id,workspace_id,title,project_id,milestone_id) values ('${r(13)}','${wsA_}','x','${P2}','${M1}')`)))
      .rejects.toThrow(/foreign key/);
  });
  it('moving a task to another project is refused while it keeps a milestone from the old one; clearing both together works', async () => {
    expect((await call(A, 6, 'tasks', 'create', r(14), wsA_, null, { title: 'linked', project_id: P1, milestone_id: M1 })).status).toBe('applied');
    await expect(call(A, 7, 'tasks', 'update', r(14), wsA_, 1, { project_id: P2 })).rejects.toThrow(/foreign key/);
    expect(await call(A, 8, 'tasks', 'update', r(14), wsA_, 1, { project_id: P2, milestone_id: null })).toMatchObject({ status: 'applied', version: 2 });
    expect((await rows(A, `select project_id, milestone_id from public.tasks where id='${r(14)}'`))[0]).toEqual({ project_id: P2, milestone_id: null });
  });
  it('a milestone cannot be moved to another project, by function or by direct update', async () => {
    await expect(call(A, 9, 'milestones', 'update', M1, wsA_, 1, { project_id: P2 })).rejects.toThrow(/not allowed/);
    await expect(as(A, () => db.query(`update public.milestones set project_id='${P2}' where id='${M1}'`))).rejects.toThrow(/permission denied/);
  });
});

describe('regression: a duplicate create never reports false success', () => {
  const d = (n: number) => `72000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const dop = (n: number) => `73000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const call = (uid: string, n: number, entity: string, kind: string, id: string, ws: string, base: number | null, payload: object = {}) =>
    as(uid, async () => (await db.query<{ r: any }>(
      `select public.apply_mutation($1::uuid,$2,$3,$4::uuid,$5::uuid,$6::int,$7::jsonb) as r`,
      [dop(n), entity, kind, id, ws, base, JSON.stringify(payload)])).rows[0].r);
  let wsA_: string, wsB_: string;
  beforeAll(async () => {
    wsA_ = (await rows(A, `select id from public.workspaces where kind='personal'`))[0].id;
    wsB_ = (await rows(B, `select id from public.workspaces where kind='personal'`))[0].id;
    expect((await call(A, 1, 'goals', 'create', d(1), wsA_, null, { title: 'first' })).status).toBe('applied');
  });

  it('a new operation reusing an id with different content is rejected, and the original row is untouched', async () => {
    expect(await call(A, 2, 'goals', 'create', d(1), wsA_, null, { title: 'second' })).toMatchObject({ status: 'rejected', reason: 'id already exists with different content' });
    expect((await rows(A, `select title from public.goals where id='${d(1)}'`))[0].title).toBe('first');
  });
  it('a genuine retry (new operation, identical requested values) converges without a second row', async () => {
    expect(await call(A, 3, 'goals', 'create', d(1), wsA_, null, { title: 'first' })).toMatchObject({ status: 'applied', noop: true, version: 1 });
    expect(Number((await rows(A, `select count(*)::int n from public.goals where id='${d(1)}'`))[0].n)).toBe(1);
  });
  it('replaying the original operation id returns its stored result', async () => {
    expect(await call(A, 1, 'goals', 'create', d(1), wsA_, null, { title: 'first' })).toMatchObject({ status: 'applied', replayed: true });
  });
  it('a soft-deleted id cannot be recreated under a new operation', async () => {
    expect(await call(A, 4, 'goals', 'delete', d(1), wsA_, 1)).toMatchObject({ status: 'applied' });
    expect(await call(A, 5, 'goals', 'create', d(1), wsA_, null, { title: 'first' })).toMatchObject({ status: 'rejected', reason: 'id was deleted' });
  });
  it("an id held by another account's workspace is rejected without revealing that it exists", async () => {
    expect(await call(B, 6, 'goals', 'create', d(1), wsB_, null, { title: 'mine' })).toMatchObject({ status: 'rejected', reason: 'id unavailable' });
    expect((await rows(A, `select title, deleted_at is not null as gone from public.goals where id='${d(1)}'`))[0]).toEqual({ title: 'first', gone: true });
  });
  it('the task-only create path has the same protection', async () => {
    const tk = d(50);
    expect((await mutate(A, 900, 'create', tk, wsA, null, { title: 'one' })).status).toBe('applied');
    expect(await mutate(A, 901, 'create', tk, wsA, null, { title: 'two' })).toMatchObject({ status: 'rejected', reason: 'id already exists with different content' });
    expect(await mutate(A, 902, 'create', tk, wsA, null, { title: 'one' })).toMatchObject({ status: 'applied', noop: true });
  });
});

// ---------------------------------------------------------------- slice 2b: habits, habit check-offs, events (migration 0007)
describe('habits, check-offs and events', () => {
  const id = (n: number) => `80000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const oid = (n: number) => `81000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const call = (uid: string, n: number, entity: string, kind: string, eid: string, ws: string, base: number | null, payload: object = {}) =>
    as(uid, async () => (await db.query<{ r: any }>(
      `select public.apply_mutation($1::uuid,$2,$3,$4::uuid,$5::uuid,$6::int,$7::jsonb) as r`,
      [oid(n), entity, kind, eid, ws, base, JSON.stringify(payload)])).rows[0].r);
  const dayOffset = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);
  let wsP: string, wsAc: string, wsPB: string;
  const H = id(1), H2 = id(2);

  beforeAll(async () => {
    wsP = (await rows(A, `select id from public.workspaces where kind='personal'`))[0].id;
    wsAc = (await rows(A, `select id from public.workspaces where kind='academic'`))[0].id;
    wsPB = (await rows(B, `select id from public.workspaces where kind='personal'`))[0].id;
    expect((await call(A, 1, 'habits', 'create', H, wsP, null, { title: 'Review pharmacology', weekdays: [1, 2, 3, 4, 5] })).status).toBe('applied');
    expect((await call(A, 2, 'habits', 'create', H2, wsP, null, { title: 'Walk' })).status).toBe('applied');
  });

  describe('habits', () => {
    it('defaults to every day when no weekdays are given', async () => {
      expect((await rows(A, `select weekdays from public.habits where id='${H2}'`))[0].weekdays).toEqual([0, 1, 2, 3, 4, 5, 6]);
    });
    it('rejects empty, out-of-range and duplicated weekdays', async () => {
      for (const [i, w] of [[], [7], [-1], [1, 1], [0, 1, 2, 3, 4, 5, 6, 0]].entries())
        await expect(call(A, 10 + i, 'habits', 'create', id(10 + i), wsP, null, { title: 'bad', weekdays: w })).rejects.toThrow(/check constraint/);
    });
    it('REGRESSION: a retry asking for a subset of the stored weekdays is not mistaken for the same request', async () => {
      // old behaviour: [1] "is contained in" [1,2,3,4,5], so a new create with [1] was reported as a successful no-op
      expect(await call(A, 20, 'habits', 'create', H, wsP, null, { title: 'Review pharmacology', weekdays: [1] }))
        .toMatchObject({ status: 'rejected', reason: 'id already exists with different content' });
      expect(await call(A, 21, 'habits', 'create', H, wsP, null, { title: 'Review pharmacology', weekdays: [1, 2, 3, 4, 5] }))
        .toMatchObject({ status: 'applied', noop: true });
    });
    it('REGRESSION: a stale update to a subset of the weekdays is a conflict, not a silent no-op', async () => {
      expect(await call(A, 22, 'habits', 'update', H, wsP, 99, { weekdays: [1] })).toMatchObject({ status: 'conflict', server: { fields: { weekdays: [1, 2, 3, 4, 5] } } });
      expect(await call(A, 23, 'habits', 'update', H, wsP, 99, { weekdays: [1, 2, 3, 4, 5] })).toMatchObject({ status: 'applied', noop: true });
    });
  });

  describe('check-offs', () => {
    const L = (n: number) => id(100 + n);
    it('records a day, and a second device sending the identical create converges', async () => {
      const today = dayOffset(0);
      expect(await call(A, 30, 'habit_logs', 'create', L(1), wsP, null, { habit_id: H, day: today, done: true })).toMatchObject({ status: 'applied', version: 1 });
      expect(await call(A, 31, 'habit_logs', 'create', L(1), wsP, null, { habit_id: H, day: today, done: true })).toMatchObject({ status: 'applied', noop: true });
      expect(Number((await rows(A, `select count(*)::int n from public.habit_logs where habit_id='${H}' and day='${today}'`))[0].n)).toBe(1);
    });
    it('a different id for the same habit and day is refused by the database', async () => {
      await expect(call(A, 32, 'habit_logs', 'create', L(2), wsP, null, { habit_id: H, day: dayOffset(0), done: true })).rejects.toThrow(/duplicate key/);
    });
    it('a conflicting duplicate (same id, different done) is rejected, not reported as success', async () => {
      expect(await call(A, 33, 'habit_logs', 'create', L(1), wsP, null, { habit_id: H, day: dayOffset(0), done: false }))
        .toMatchObject({ status: 'rejected', reason: 'id already exists with different content' });
    });
    it('unticking is an update to done=false, and the row survives', async () => {
      expect(await call(A, 34, 'habit_logs', 'update', L(1), wsP, 1, { done: false })).toMatchObject({ status: 'applied', version: 2 });
      expect((await rows(A, `select done from public.habit_logs where id='${L(1)}'`))[0].done).toBe(false);
    });
    it('habit and day are fixed after creation', async () => {
      await expect(call(A, 35, 'habit_logs', 'update', L(1), wsP, 2, { day: dayOffset(-1) })).rejects.toThrow(/not allowed after creation/);
      await expect(call(A, 36, 'habit_logs', 'update', L(1), wsP, 2, { habit_id: H2 })).rejects.toThrow(/not allowed after creation/);
      await expect(as(A, () => db.query(`update public.habit_logs set day = '2020-01-01' where id='${L(1)}'`))).rejects.toThrow(/permission denied/);
    });
    it('allows past days, refuses a day later than tomorrow in UTC (covers UTC+14), and refuses nonsense dates', async () => {
      expect((await call(A, 37, 'habit_logs', 'create', L(3), wsP, null, { habit_id: H, day: dayOffset(-3), done: true })).status).toBe('applied');
      expect((await call(A, 38, 'habit_logs', 'create', L(4), wsP, null, { habit_id: H, day: dayOffset(1), done: true })).status).toBe('applied');
      await expect(call(A, 39, 'habit_logs', 'create', L(5), wsP, null, { habit_id: H, day: dayOffset(2), done: true })).rejects.toThrow(/in the future/);
      await expect(call(A, 40, 'habit_logs', 'create', L(6), wsP, null, { habit_id: H, day: '1999-12-31', done: true })).rejects.toThrow(/check constraint/);
    });
    it('cannot attach a check-off to a habit in another workspace, or to a habit that does not exist', async () => {
      await expect(call(A, 41, 'habit_logs', 'create', L(7), wsAc, null, { habit_id: H, day: dayOffset(-5), done: true })).rejects.toThrow(/foreign key/);
      await expect(call(A, 42, 'habit_logs', 'create', L(8), wsP, null, { habit_id: id(999), day: dayOffset(-5), done: true })).rejects.toThrow(/foreign key/);
    });
  });

  describe('events', () => {
    const E = (n: number) => id(200 + n);
    const base = { title: 'Pharmacology lecture', starts_at: '2026-11-06T09:00:00Z', ends_at: '2026-11-06T11:00:00Z', timezone: 'Africa/Accra' };
    it('creates an event with a timezone and an optional repeat rule', async () => {
      expect(await call(A, 50, 'events', 'create', E(1), wsP, null, { ...base, recurrence: 'weekly', recurrence_until: '2026-12-18' })).toMatchObject({ status: 'applied', version: 1 });
    });
    it('rejects an end before the start, an unknown repeat, an until-date without a repeat, and an until-date before the start', async () => {
      await expect(call(A, 51, 'events', 'create', E(2), wsP, null, { ...base, ends_at: '2026-11-06T08:00:00Z' })).rejects.toThrow(/check constraint/);
      await expect(call(A, 52, 'events', 'create', E(3), wsP, null, { ...base, recurrence: 'yearly' })).rejects.toThrow(/check constraint/);
      await expect(call(A, 53, 'events', 'create', E(4), wsP, null, { ...base, recurrence_until: '2026-12-18' })).rejects.toThrow(/check constraint/);
      await expect(call(A, 54, 'events', 'create', E(5), wsP, null, { ...base, recurrence: 'daily', recurrence_until: '2026-01-01' })).rejects.toThrow(/check constraint/);
    });
    it('rejects malformed timezone names', async () => {
      for (const [i, tz] of ['', 'Africa Accra', "UTC'; drop table x;--", 'a'.repeat(70)].entries())
        await expect(call(A, 55 + i, 'events', 'create', E(10 + i), wsP, null, { ...base, timezone: tz })).rejects.toThrow(/check constraint/);
    });
    it('REGRESSION: the same instant written with a different UTC offset is a genuine retry, not "different content"', async () => {
      // old behaviour compared the JSON text, so 09:00Z vs 10:00+01:00 looked different and a real retry was rejected
      const res = await call(A, 60, 'events', 'create', E(1), wsP, null, { ...base, starts_at: '2026-11-06T10:00:00+01:00', recurrence: 'weekly', recurrence_until: '2026-12-18' });
      expect(res).toMatchObject({ status: 'applied', noop: true });
    });
    it('REGRESSION: a different instant is still rejected', async () => {
      expect(await call(A, 61, 'events', 'create', E(1), wsP, null, { ...base, starts_at: '2026-11-06T09:30:00Z', recurrence: 'weekly', recurrence_until: '2026-12-18' }))
        .toMatchObject({ status: 'rejected', reason: 'id already exists with different content' });
    });
    it('updates with a stale version conflict and report the server values for the fields asked about', async () => {
      expect(await call(A, 62, 'events', 'update', E(1), wsP, 1, { title: 'Moved lecture' })).toMatchObject({ status: 'applied', version: 2 });
      expect(await call(A, 63, 'events', 'update', E(1), wsP, 1, { title: 'Other title' })).toMatchObject({ status: 'conflict', server: { version: 2, fields: { title: 'Moved lecture' } } });
    });
  });

  describe('isolation and permissions', () => {
    it("user B cannot read A's habits, check-offs or events", async () => {
      for (const t of ['habits', 'habit_logs', 'events']) expect(await rows(B, `select 1 from public.${t}`)).toHaveLength(0);
    });
    it("user B cannot write into A's workspace or change A's rows", async () => {
      await expect(call(B, 70, 'habits', 'create', id(300), wsP, null, { title: 'planted' })).rejects.toThrow(/row-level security/);
      expect((await call(B, 71, 'habits', 'update', H, wsP, 1, { title: 'hacked' })).status).toBe('rejected');
      expect((await call(B, 72, 'events', 'delete', id(201), wsP, 1)).status).toBe('rejected');
    });
    it("B cannot attach a check-off to A's habit from B's own workspace", async () => {
      await expect(call(B, 73, 'habit_logs', 'create', id(301), wsPB, null, { habit_id: H, day: dayOffset(-9), done: true })).rejects.toThrow(/foreign key/);
    });
    it('anon is locked out and clients cannot bypass the function with direct writes', async () => {
      for (const t of ['habits', 'habit_logs', 'events']) await expect(rows(null, `select * from public.${t}`)).rejects.toThrow(/permission denied/);
      await expect(as(A, () => db.query(`insert into public.habits(id,workspace_id,title,version) values ('${id(302)}','${wsP}','x',9)`))).rejects.toThrow(/permission denied/);
      await expect(as(A, () => db.query(`delete from public.events`))).rejects.toThrow(/permission denied/);
      await expect(as(A, () => db.query(`update public.habit_logs set version = 1`))).rejects.toThrow(/permission denied/);
    });
    it('server-owned and unknown fields are refused', async () => {
      await expect(call(A, 74, 'events', 'create', id(303), wsP, null, { ...base3(), created_by: B })).rejects.toThrow(/not allowed/);
      await expect(call(A, 75, 'habits', 'update', H, wsP, 99, { version: 5 })).rejects.toThrow(/not allowed/);
    });
    it('all three tables are audited under their own names', async () => {
      const t = (await rows(A, `select distinct table_name from public.audit_log where table_name in ('habits','habit_logs','events') order by 1`)).map(r => r.table_name);
      expect(t).toEqual(['events', 'habit_logs', 'habits']);
    });
  });
  function base3() { return { title: 'x', starts_at: '2026-11-06T09:00:00Z', ends_at: '2026-11-06T10:00:00Z' }; }
});

it('personal finance: privileges, scoped links, exact transfers, replay, corrections and pause', async()=>{
  const file=(name:string)=>readFileSync('release/finance/'+name+'.sql','utf8');
  const check=async()=> (await db.query<{baseline:string}>(file('preflight'))).rows[0].baseline;
  expect(await check()).toBe('READY');
  await db.exec(file('0008_personal_finance'));
  expect(await check()).toBe('STOP');
  const post=(n:number,kind:string,minor:string,src?:number,dest?:number,category?:number,target?:number,
              actor=A,ws=wsA,title=kind+n)=>as(actor,()=>db.query(
    'select public.finance_post($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
    [ws,op(n),kind,title,minor,'2025-01-01',...[src,dest,category,target].map(x=>x?op(x):null)]));
  const snap=async(uid:string|null=A,ws=wsA)=> (await rows(uid,`select public.finance_snapshot('${ws}') as j`))[0].j;
  const balances=async()=> (await snap()).filter((r:any)=>r.kind==='account').map((r:any)=>r.balance).sort();
  await expect(snap(null)).rejects.toThrow();
  await expect(snap(B)).rejects.toThrow('access denied');
  await expect(snap(A,(await rows(A,"select id from workspaces where kind='academic'"))[0].id)).rejects.toThrow();
  await expect(rows(A,'select * from public.finance_journal')).rejects.toThrow();
  await expect(rows(A,'delete from public.finance_journal')).rejects.toThrow();
  await expect(post(1,'account','0',0,0,0,0,B)).rejects.toThrow('access denied');
  await post(1,'account','10000');
  await post(2,'account','-100');
  await post(3,'category','0');
  await post(4,'income','500',1);
  await post(5,'expense','199',1,0,3);
  await post(6,'transfer','1234',1,2);
  await post(6,'transfer','1234',1,2);
  expect(await balances()).toEqual(['1134','9067']);
  expect(await snap(B,wsB)).toEqual([]);
  await expect(post(6,'transfer','1235',1,2)).rejects.toThrow('operation mismatch');
  await expect(post(7,'transfer','10',1,1)).rejects.toThrow();
  await expect(post(7,'transfer','10',1,3)).rejects.toThrow();
  await expect(post(7,'income','-10',1)).rejects.toThrow();
  await expect(post(7,'income','1.1',1)).rejects.toThrow();
  await expect(post(7,'income','1',1,0,2)).rejects.toThrow();
  await expect(post(7,'expense','1',1,0,0,0,B,wsB)).rejects.toThrow();
  await post(7,'void','0',0,0,0,6);
  await post(7,'void','0',0,0,0,6);
  await expect(post(8,'void','0',0,0,0,6)).rejects.toThrow();
  await expect(post(8,'void','0',0,0,0,7)).rejects.toThrow();
  await post(8,'adjust','-1',1);
  expect(await balances()).toEqual(['-100','10300']);
  expect(await snap()).toHaveLength(8);
  await db.exec(file('pause'));
  await expect(snap()).rejects.toThrow();
  await expect(post(9,'income','2',1)).rejects.toThrow();
  expect((await db.query('select * from public.finance_journal')).rows).toHaveLength(8);
});
