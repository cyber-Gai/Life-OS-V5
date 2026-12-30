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
