-- Additive only. Existing drafts stay in the browser until explicitly saved.
create table public.private_thoughts (
  id uuid primary key,
  actor uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  kind text not null check (kind in ('Thought','Idea')),
  body text not null check (body ~ '[^[:space:]]' and length(body)<=5000),
  created_at timestamptz not null default now(),
  revision uuid not null default gen_random_uuid()
);
create index private_thoughts_feed on public.private_thoughts(actor, workspace_id, created_at desc, id desc);
alter table public.private_thoughts enable row level security;
revoke all on public.private_thoughts from public, anon, authenticated, service_role;
grant select, delete, insert(id, actor, workspace_id, kind, body), update(body)
  on public.private_thoughts to authenticated;
-- FOR ALL applies USING as WITH CHECK too. Scope and revision are immutable to clients.
create policy private_thoughts_owner on public.private_thoughts for all to authenticated
using (actor=(select auth.uid()) and exists (
  select 1 from public.workspaces w join public.memberships m on m.workspace_id=w.id
  where w.id=private_thoughts.workspace_id and w.owner_id=(select auth.uid())
    and m.user_id=(select auth.uid()) and m.role='owner'
));
create function public.advance_private_thought() returns trigger language plpgsql
security invoker set search_path='' as $$
begin
  new.revision := gen_random_uuid();
  return new;
end
$$;
revoke all on function public.advance_private_thought() from public, anon, authenticated, service_role;
create trigger private_thought_revision before update on public.private_thoughts
for each row execute function public.advance_private_thought();
