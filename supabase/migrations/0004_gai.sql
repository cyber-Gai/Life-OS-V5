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
