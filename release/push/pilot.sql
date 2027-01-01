begin;
create table public.push_device(
 owner_id uuid primary key references auth.users(id) on delete cascade,
 endpoint text unique not null check(length(endpoint)<=1024),
 unique(owner_id,endpoint)
);
create table public.push_alarm(
 owner_id uuid not null, endpoint text not null,
 slot text not null, due timestamptz not null, claimed timestamptz,
 primary key(owner_id,slot),
 foreign key(owner_id,endpoint) references public.push_device(owner_id,endpoint) on delete cascade
);
alter table public.push_device enable row level security;
alter table public.push_alarm enable row level security;
revoke all on public.push_device,public.push_alarm from public,anon,authenticated,service_role;
grant select,insert,delete on public.push_device to service_role;
grant select,insert on public.push_alarm to service_role;
create function public.claim_push(p_owner uuid)
returns table(destination text) language sql security definer set search_path='' as $$
 update public.push_alarm a set claimed=now()
 where a.owner_id=p_owner and a.claimed is null and a.due between now()-interval '5 minutes' and now()
 returning a.endpoint
$$;
revoke all on function public.claim_push(uuid) from public,anon,authenticated;
grant execute on function public.claim_push(uuid) to service_role;
commit;
