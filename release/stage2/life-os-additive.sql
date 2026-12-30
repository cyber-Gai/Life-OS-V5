-- Life OS only. Target requires the verified stage 2 schema and no Gai objects.
-- Direct SQL transaction for review only. Never replay the baseline migrations.
begin;
set local lock_timeout = '3s';
do $preflight$
begin
  if to_regclass('public.gai_memory') is not null or to_regclass('public.gai_reservations') is not null or
     to_regclass('public.gai_reservations_day') is not null or exists (
       select from pg_proc where pronamespace='public'::regnamespace and proname in ('reserve_gai','save_gai_memory')
     ) then raise exception 'Existing Gai object. Stop for reconciliation.'; end if;
  if (select count(*) from pg_class where relnamespace='public'::regnamespace and relkind='r' and relrowsecurity and
      relname in ('workspaces','memberships','tasks','applied_ops','audit_log','goals','projects','milestones','habits','habit_logs','events'))<>11
     or to_regprocedure('public.apply_mutation(uuid,text,text,uuid,uuid,integer,jsonb)') is null
     then raise exception 'Expected stage 2 schema missing'; end if;
end $preflight$;
-- No prompts, replies or tokens. Keep request identities across UTC boundaries.
create table public.gai_reservations (
  actor uuid not null,
  request_id uuid not null,
  day date not null,
  micros bigint not null check (micros > 0),
  primary key (actor, request_id)
);
create index gai_reservations_day on public.gai_reservations(day, actor);
alter table public.gai_reservations enable row level security;
revoke all on public.gai_reservations from public, anon, authenticated, service_role;

create function public.reserve_gai(actor_id uuid, workspace uuid, rid uuid,
  charge bigint, daily_calls integer, user_cap bigint, global_cap bigint)
returns text language plpgsql security definer set search_path = '' as $$
declare
  today date;
  calls bigint;
  mine numeric;
  total numeric;
begin
  if not exists (select from public.memberships m join public.workspaces w on w.id=m.workspace_id
    where m.workspace_id=workspace and m.user_id=actor_id and w.owner_id=actor_id and m.role='owner')
    then return 'forbidden'; end if;
  if rid is null or coalesce(charge,0)<=0 or coalesce(daily_calls,0)<=0
    or coalesce(user_cap,0)<=0 or coalesce(global_cap,0)<=0 then return 'limited'; end if;
  -- Serialize reservations globally. Read committed obtains a fresh snapshot after waiting.
  if current_setting('transaction_isolation') <> 'read committed' then return 'limited'; end if;
  lock table public.gai_reservations in share row exclusive mode;
  today := (clock_timestamp() at time zone 'UTC')::date;
  if exists (select from public.gai_reservations where actor=actor_id and request_id=rid)
    then return 'duplicate'; end if;
  select count(*) filter(where actor=actor_id), coalesce(sum(micros) filter(where actor=actor_id),0),
    coalesce(sum(micros),0) into calls,mine,total from public.gai_reservations where day=today;
  if calls>=daily_calls or mine+charge>user_cap or total+charge>global_cap then return 'limited'; end if;
  insert into public.gai_reservations values(actor_id,rid,today,charge);
  return 'reserved';
end $$;
revoke all on function public.reserve_gai(uuid,uuid,uuid,bigint,integer,bigint,bigint) from public,anon,authenticated;
grant execute on function public.reserve_gai(uuid,uuid,uuid,bigint,integer,bigint,bigint) to service_role;

-- One user-curated note per owned workspace. Null content retains a deletion fence.
create table public.gai_memory (
  workspace_id uuid references public.workspaces(id) on delete cascade,
  actor uuid references auth.users(id) on delete cascade,
  revision uuid not null default gen_random_uuid(),
  note text check (note is null or (length(btrim(note)) between 1 and 300 and length(note)<=300)),
  primary key(workspace_id,actor)
);
alter table public.gai_memory enable row level security;
revoke all on public.gai_memory from public,anon,authenticated;
grant select on public.gai_memory to authenticated;
create policy memory_owner on public.gai_memory for select to authenticated using (
  actor=auth.uid() and exists (
    select from public.workspaces w join public.memberships m on w.id=m.workspace_id
    where w.id=gai_memory.workspace_id and w.owner_id=auth.uid() and m.user_id=auth.uid() and m.role='owner'
  )
);

create function public.save_gai_memory(ws uuid, expected uuid, content text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  uid uuid := auth.uid();
  next_revision uuid;
begin
  if not exists (select from public.workspaces w join public.memberships m on w.id=m.workspace_id
    where w.id=ws and w.owner_id=uid and m.user_id=uid and m.role='owner')
    then raise exception 'access denied'; end if;
  if expected is null and content is not null then
    insert into public.gai_memory(workspace_id,actor,note) values(ws,uid,content)
      on conflict do nothing returning revision into next_revision;
  else
    update public.gai_memory set note=content, revision=gen_random_uuid()
      where workspace_id=ws and actor=uid and revision=expected returning revision into next_revision;
  end if;
  if next_revision is null then raise exception 'reload memory'; end if;
  return next_revision;
end $$;
revoke all on function public.save_gai_memory(uuid,uuid,text) from public,anon;
grant execute on function public.save_gai_memory(uuid,uuid,text) to authenticated;

commit;
