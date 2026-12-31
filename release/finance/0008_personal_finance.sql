begin;
-- Existing tables and functions are never replaced. All identifiers are actor scoped.
create table public.finance_journal (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  actor uuid not null references auth.users(id) on delete cascade,
  id uuid not null,
  kind text not null check(kind in ('account','category','income','expense','transfer','adjust','void')),
  label text not null check(length(label)<=100 and label=btrim(label) and label !~ '[[:cntrl:]]'),
  amount bigint not null check(amount between -999999999999 and 999999999999),
  day date not null check(day between date '1900-01-01' and date '9999-12-31'),
  src uuid, dest uuid, category uuid, original uuid,
  recorded timestamptz not null default clock_timestamp(),
  primary key(workspace_id,actor,id),
  unique(workspace_id,actor,original),
  foreign key(workspace_id,actor,src) references public.finance_journal,
  foreign key(workspace_id,actor,dest) references public.finance_journal,
  foreign key(workspace_id,actor,category) references public.finance_journal,
  foreign key(workspace_id,actor,original) references public.finance_journal,
  check((kind in ('income','expense','transfer','adjust')) = (src is not null)),
  check((kind='transfer') = (dest is not null) and (dest is null or dest<>src)),
  check((kind='void') = (original is not null)),
  check(category is null or kind in ('income','expense')),
  check(kind in ('income','expense','transfer') or length(label)>0),
  check(case when kind in ('category','void') then amount=0 when kind='account' then true
        when kind='adjust' then amount<>0 else amount>0 end)
);
create unique index finance_names on public.finance_journal(workspace_id,actor,kind,lower(label))
  where kind in ('account','category');
alter table public.finance_journal enable row level security;
revoke all on public.finance_journal from public,anon,authenticated,service_role;
-- No direct API grants or permissive policies. Only the guarded RPCs access this table.
create function public.finance_post(ws uuid, op uuid, action text, title text, minor text, booked date,
  account uuid, destination uuid, bucket uuid, target uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  uid uuid:=auth.uid();
  previous public.finance_journal%rowtype;
  cents bigint;
begin
  if uid is null or not exists(select from public.workspaces w join public.memberships m on m.workspace_id=w.id
    where w.id=ws and w.owner_id=uid and w.kind='personal' and m.user_id=uid and m.role='owner'
    for share of w,m) then raise exception 'access denied'; end if;
  if op is null or minor is null or minor !~ '^-?[0-9]{1,12}$' or booked>(now() at time zone 'Africa/Accra')::date
    then raise exception 'invalid entry'; end if;
  cents:=minor::bigint;
  -- Serialize writers per owner and workspace. Retries are compared before validating new links.
  perform pg_advisory_xact_lock(hashtextextended(ws::text||uid::text,0));
  select * into previous from public.finance_journal where workspace_id=ws and actor=uid and id=op;
  if found then
    if row(previous.kind,previous.label,previous.amount,previous.day,previous.src,previous.dest,previous.category,previous.original)
       is distinct from row(action,title,cents,booked,account,destination,bucket,target)
       then raise exception 'operation mismatch'; end if;
    return op;
  end if;
  if exists(select from (values(account,'account'),(destination,'account'),(bucket,'category')) v(ref,k)
    where ref is not null and not exists(select from public.finance_journal j
      where j.workspace_id=ws and j.actor=uid and j.id=v.ref and j.kind=v.k))
    then raise exception 'invalid reference'; end if;
  if target is not null and not exists(select from public.finance_journal j where j.workspace_id=ws
     and j.actor=uid and j.id=target and j.kind in ('income','expense','adjust','transfer'))
    then raise exception 'invalid correction'; end if;
  insert into public.finance_journal(workspace_id,actor,id,kind,label,amount,day,src,dest,category,original)
    values(ws,uid,op,action,title,cents,booked,account,destination,bucket,target);
  return op;
end $$;

create function public.finance_snapshot(ws uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare uid uuid:=auth.uid();
begin
  if uid is null or not exists(select from public.workspaces w join public.memberships m on m.workspace_id=w.id
    where w.id=ws and w.owner_id=uid and w.kind='personal' and m.user_id=uid and m.role='owner')
    then raise exception 'access denied'; end if;
  return (
    with journal as materialized (select id,kind,label,day,amount,src,dest,category,original,recorded
      from public.finance_journal where workspace_id=ws and actor=uid),
    live as (select j.* from journal j where not exists(select from journal v where v.original=j.id)),
    legs as (
      select id,amount from live where kind='account'
      union all select src,case when kind in ('expense','transfer') then -amount else amount end from live where src is not null
      union all select dest,amount from live where kind='transfer'),
    balances as (select id,sum(amount)::text balance from legs group by id)
    select coalesce(jsonb_agg((to_jsonb(j)-'amount')||jsonb_build_object('minor',j.amount::text,'balance',b.balance)
      order by j.day desc,j.recorded desc,j.id),'[]'::jsonb) from journal j left join balances b using(id)
  );
end $$;
revoke all on function public.finance_post(uuid,uuid,text,text,text,date,uuid,uuid,uuid,uuid),
  public.finance_snapshot(uuid) from public,anon,authenticated,service_role;
grant execute on function public.finance_post(uuid,uuid,text,text,text,date,uuid,uuid,uuid,uuid),
  public.finance_snapshot(uuid) to authenticated;
commit;
