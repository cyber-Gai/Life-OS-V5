import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const db=new PGlite();
await db.exec(`
create role authenticated; create role anon;create role service_role;
create schema auth;create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$select current_setting('fixture.actor')::uuid$$;
grant usage on schema auth,public to authenticated;
`);
const people=[crypto.randomUUID(),crypto.randomUUID()];
for(const person of people)await db.query('insert into auth.users values ($1)',[person]);
for(const path of ['supabase/migrations/0001_init.sql','supabase/migrations/0002_hardening.sql','release/companion/0009_conversation.sql'])
 await db.exec(readFileSync(path,'utf8').replace(/create extension[^;]*;/gi,''));
async function login(i){await db.exec("set role authenticated;set fixture.actor='"+people[i]+"'; select * from public.ensure_default_workspaces()")}
await login(0);
const [a,b]=(await db.query('select id from workspaces')).rows;
const write=async (rev,op='append',ws=a.id)=> (await db.query("select change_gai_conversation($1,$2,$3,'hello','world') as rev",[ws,rev,op])).rows[0].rev;
const read=async()=> (await db.query('select * from gai_conversation')).rows;
let rev=await write(null);
await assert.rejects(write(null));
await assert.rejects(write(rev,'append',b.id));
await assert.rejects(db.query("update gai_conversation set turns='[]'"));
await login(1);
assert.equal((await read()).length,0);
await assert.rejects(write(rev));
await assert.rejects(write(rev,'clear'));
await login(0);
for(let i=0;i<21;i++)rev=await write(rev);
assert.equal((await read())[0].turns.length,20);
await write(rev,'clear');
await assert.rejects(write(rev));
assert.deepEqual((await read())[0].turns,[]);
await db.close();
console.log('Conversation isolation, retention, erase and stale retry passed');
