// Local-only JSON pipe between the browser fixture and disposable PostgreSQL.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { createInterface } from 'node:readline';
const db = new PGlite();
const actor = '00000000-0000-4000-8000-00000000000a';
await db.exec(`
create role authenticated; create role anon; create role service_role;
create schema auth; create table auth.users(id uuid primary key);
insert into auth.users values ('${actor}');
create function auth.uid() returns uuid language sql stable as $$ select '${actor}'::uuid $$;
grant usage on schema auth,public to authenticated;`);
for (const f of readdirSync('supabase/migrations')
  .filter((f) => f.endsWith('.sql'))
  .sort()) {
  await db.exec(readFileSync('supabase/migrations/' + f, 'utf8').replace(/create extension[^;]*;/gi, ''));
}
await db.exec(readFileSync('release/finance/0008_personal_finance.sql', 'utf8'));
await db.exec('set role authenticated; select * from public.ensure_default_workspaces()');
const workspaces = (
  await db.query(
    "select id,kind,name from public.workspaces where kind in ('personal','academic') order by kind desc",
  )
).rows;
console.log(JSON.stringify(workspaces));
for await (const line of createInterface({ input: process.stdin })) {
  const { rpc, p } = JSON.parse(line);
  try {
    const result =
      rpc === 'finance_snapshot'
        ? await db.query('select public.finance_snapshot($1) as value', [p.ws])
        : await db.query('select public.finance_post($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) as value', [
            p.ws,
            p.op,
            p.action,
            p.title,
            p.minor,
            p.booked,
            p.account,
            p.destination,
            p.bucket,
            p.target,
          ]);
    console.log(JSON.stringify({ value: result.rows[0].value }));
  } catch (e) {
    console.log(JSON.stringify({ code: e.code, message: e.message }));
  }
}
await db.close();
