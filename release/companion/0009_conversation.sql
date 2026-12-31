begin;
create table public.gai_conversation (
  workspace_id uuid references public.workspaces(id) on delete cascade,
  actor uuid references auth.users(id) on delete cascade,
  revision uuid not null default gen_random_uuid(),
  turns jsonb not null default '[]' check (jsonb_array_length(turns)<=20),
  primary key(workspace_id,actor)
);
alter table public.gai_conversation enable row level security;
revoke all on public.gai_conversation from public, anon, authenticated;
grant select on public.gai_conversation to authenticated;
create policy conversation_owner on public.gai_conversation for select to authenticated using (
 actor=auth.uid() and exists(select from public.workspaces w join public.memberships m on m.workspace_id=w.id
 where w.id=gai_conversation.workspace_id and w.owner_id=auth.uid() and m.user_id=auth.uid() and m.role='owner')
);

-- An empty array retains a revision fence so stale clients cannot restore erased messages.
create function public.change_gai_conversation(ws uuid, expected uuid, operation text, question text default null, answer text default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 uid uuid := auth.uid();
 rev uuid;
 items jsonb;
begin
 if not exists(select from public.workspaces w join public.memberships m on m.workspace_id=w.id
 where w.id=ws and w.owner_id=uid and m.user_id=uid and m.role='owner') then raise exception 'access denied'; end if;
 select c.revision,c.turns into rev,items from public.gai_conversation c where workspace_id=ws and actor=uid for update;
 if expected is distinct from rev then raise exception 'refresh conversation'; end if;
 if operation='append' and length(question) between 1 and 200 and length(answer) between 1 and 8192 then
   items:=coalesce(items,'[]'::jsonb)||jsonb_build_array(jsonb_build_object('question',question,'answer',answer));
   if jsonb_array_length(items)>20 then items:=items-0; end if;
 elsif operation='clear' and rev is not null then items:='[]'::jsonb;
 else raise exception 'invalid change'; end if;
 if rev is null then
   insert into public.gai_conversation(workspace_id,actor,turns) values(ws,uid,items) returning revision into rev;
 else
   update public.gai_conversation set turns=items,revision=gen_random_uuid() where workspace_id=ws and actor=uid returning revision into rev;
 end if;
 return rev;
end $$;
revoke all on function public.change_gai_conversation(uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.change_gai_conversation(uuid,uuid,text,text,text) to authenticated;
commit;
