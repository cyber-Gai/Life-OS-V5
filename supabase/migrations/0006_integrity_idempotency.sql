-- Life OS V5 — 0006 integrity and idempotency fixes (review findings 2 and 4).
-- Never edit 0001–0003 once applied; this migration layers on top of them.

------------------------------------------------------------------ 1. milestone must belong to the task's project
-- Refuse to proceed if existing rows already break the new rule. Fix those rows by hand, then re-run this file.
do $$
declare n int;
begin
  select count(*) into n from public.tasks t
   where t.milestone_id is not null
     and not exists (
       select 1 from public.milestones m
        where m.id = t.milestone_id and m.project_id = t.project_id and m.workspace_id = t.workspace_id);
  if n > 0 then
    raise exception '0006 aborted: % task(s) reference a milestone from another project, or a milestone with no project. Fix them, then re-run.', n;
  end if;
end $$;

alter table public.milestones drop constraint if exists milestones_id_project_ws_key;
alter table public.milestones add constraint milestones_id_project_ws_key unique (id, project_id, workspace_id);

alter table public.tasks drop constraint if exists tasks_milestone_fk;
alter table public.tasks add constraint tasks_milestone_fk
  foreign key (milestone_id, project_id, workspace_id)
  references public.milestones (id, project_id, workspace_id);

alter table public.tasks drop constraint if exists tasks_milestone_needs_project;
alter table public.tasks add constraint tasks_milestone_needs_project
  check (milestone_id is null or project_id is not null);

-- A milestone's project is set at creation and fixed afterwards. Changing it could orphan or silently re-home tasks.
revoke update (project_id) on public.milestones from authenticated;
create or replace function public.immutable_after_create(p_entity text) returns text[]
language sql immutable set search_path = '' as $$
  select case p_entity when 'milestones' then array['project_id'] else array[]::text[] end
$$;
revoke all on function public.immutable_after_create(text) from public, anon;
grant execute on function public.immutable_after_create(text) to authenticated;

------------------------------------------------------------------ 2. duplicate creates must not report false success
-- Shared rule for a create whose id already exists:
--   other workspace / invisible to caller  -> rejected ('id unavailable')
--   same workspace, soft-deleted           -> rejected ('id was deleted')
--   same workspace, requested values match -> applied, noop (a genuine retry: the record is exactly what was asked for)
--   same workspace, different values       -> rejected ('id already exists with different content')
create or replace function public.apply_mutation(
  p_op_id uuid, p_entity text, p_kind text, p_id uuid, p_workspace_id uuid,
  p_base_version integer default null, p_payload jsonb default '{}'::jsonb
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_cols text[] := public.mutable_columns(p_entity);
  v_keys text[]; v_bad text[]; v_list text;
  v_prev jsonb; v_row jsonb; v_result jsonb; v_inserted int;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if v_cols is null then raise exception 'unknown entity %', p_entity using errcode = '22023'; end if;
  if p_kind not in ('create','update','delete') then raise exception 'unknown mutation kind %', p_kind using errcode = '22023'; end if;
  if p_kind in ('update','delete') and p_base_version is null then raise exception 'base_version is required for %', p_kind using errcode = '22023'; end if;
  if jsonb_typeof(p_payload) <> 'object' then raise exception 'payload must be an object' using errcode = '22023'; end if;

  v_keys := array(select jsonb_object_keys(p_payload));
  v_bad  := array(select unnest(v_keys) except select unnest(v_cols));
  if cardinality(v_bad) > 0 then raise exception 'field(s) not allowed for %: %', p_entity, array_to_string(v_bad, ', ') using errcode = '22023'; end if;
  if p_kind <> 'create' then
    v_bad := array(select unnest(v_keys) intersect select unnest(public.immutable_after_create(p_entity)));
    if cardinality(v_bad) > 0 then raise exception 'field(s) not allowed after creation for %: %', p_entity, array_to_string(v_bad, ', ') using errcode = '22023'; end if;
  end if;
  v_list := (select string_agg(format('%I', k), ', ') from unnest(v_keys) k);

  perform pg_advisory_xact_lock(hashtextextended(p_op_id::text, 0));
  select r.result into v_prev from public.applied_ops r where r.op_id = p_op_id and r.user_id = v_uid;
  if found then return v_prev || jsonb_build_object('replayed', true); end if;

  if p_kind = 'create' then
    if v_list is null then
      execute format('insert into public.%I (id, workspace_id) values ($1, $2) on conflict (id) do nothing', p_entity) using p_id, p_workspace_id;
    else
      execute format('insert into public.%1$I (id, workspace_id, %2$s) select $1, $2, %2$s from jsonb_populate_record(null::public.%1$I, $3) on conflict (id) do nothing',
                     p_entity, v_list) using p_id, p_workspace_id, p_payload;
    end if;
    get diagnostics v_inserted = row_count;

    if v_inserted = 1 then
      execute format('select to_jsonb(t) from public.%I t where t.id = $1', p_entity) into v_row using p_id;
      v_result := jsonb_build_object('status', 'applied', 'version', (v_row->>'version')::int);
    else
      -- The id is taken. Read it as the caller; rows the caller cannot see are indistinguishable from "does not exist".
      execute format('select to_jsonb(t) from public.%I t where t.id = $1', p_entity) into v_row using p_id;
      if v_row is null or (v_row->>'workspace_id')::uuid <> p_workspace_id then
        v_result := jsonb_build_object('status', 'rejected', 'reason', 'id unavailable');
      elsif v_row->>'deleted_at' is not null then
        v_result := jsonb_build_object('status', 'rejected', 'reason', 'id was deleted');
      elsif v_row @> p_payload then
        v_result := jsonb_build_object('status', 'applied', 'version', (v_row->>'version')::int, 'noop', true);
      else
        v_result := jsonb_build_object('status', 'rejected', 'reason', 'id already exists with different content');
      end if;
    end if;
  else
    execute format('select to_jsonb(t) from public.%I t where t.id = $1 and t.workspace_id = $2 for update', p_entity) into v_row using p_id, p_workspace_id;
    if v_row is null then
      v_result := jsonb_build_object('status', 'rejected', 'reason', 'not found');
    elsif p_kind = 'delete' and v_row->>'deleted_at' is not null then
      v_result := jsonb_build_object('status', 'applied', 'version', (v_row->>'version')::int, 'noop', true);
    elsif v_row->>'deleted_at' is not null then
      v_result := jsonb_build_object('status', 'conflict', 'server', jsonb_build_object('version', (v_row->>'version')::int, 'deleted', true, 'title', v_row->>'title', 'fields', '{}'::jsonb));
    elsif (v_row->>'version')::int = p_base_version then
      if p_kind = 'delete' then
        execute format('update public.%I set deleted_at = now() where id = $1', p_entity) using p_id;
      elsif v_list is not null then
        execute format('update public.%1$I set (%2$s) = (select %2$s from jsonb_populate_record(null::public.%1$I, $2)) where id = $1', p_entity, v_list) using p_id, p_payload;
      end if;
      execute format('select to_jsonb(t) from public.%I t where t.id = $1', p_entity) into v_row using p_id;
      v_result := jsonb_build_object('status', 'applied', 'version', (v_row->>'version')::int);
    elsif p_kind = 'update' and v_row @> p_payload then
      v_result := jsonb_build_object('status', 'applied', 'version', (v_row->>'version')::int, 'noop', true);
    else
      v_result := jsonb_build_object('status', 'conflict', 'server', jsonb_build_object(
        'version', (v_row->>'version')::int, 'deleted', false, 'title', v_row->>'title',
        'fields', (select coalesce(jsonb_object_agg(k, v_row->k), '{}'::jsonb) from unnest(v_keys) k)));
    end if;
  end if;

  insert into public.applied_ops(op_id, user_id, entity, kind, task_id, workspace_id, result)
  values (p_op_id, v_uid, p_entity, p_kind, p_id, p_workspace_id, v_result);
  return v_result;
end $$;

-- The task-only function from 0002 is a second write path with the same create bug. Creates now delegate to apply_mutation.
create or replace function public.apply_task_mutation(
  p_op_id uuid, p_kind text, p_task_id uuid, p_workspace_id uuid,
  p_base_version integer default null, p_payload jsonb default '{}'::jsonb
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_uid    uuid := auth.uid();
  v_prev   jsonb;
  v_row    public.tasks%rowtype;
  v_want   boolean;
  v_result jsonb;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if p_kind not in ('create','toggle','delete') then
    raise exception 'unknown mutation kind %', p_kind using errcode = '22023';
  end if;
  if p_kind in ('toggle','delete') and p_base_version is null then
    raise exception 'base_version is required for %', p_kind using errcode = '22023';
  end if;

  if p_kind = 'create' then
    return public.apply_mutation(p_op_id, 'tasks', 'create', p_task_id, p_workspace_id, null,
      jsonb_strip_nulls(jsonb_build_object('title', p_payload->'title', 'priority', p_payload->'priority', 'due', p_payload->'due', 'done', p_payload->'done')));
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_op_id::text, 0));
  select r.result into v_prev from public.applied_ops r where r.op_id = p_op_id and r.user_id = v_uid;
  if found then return v_prev || jsonb_build_object('replayed', true); end if;

  select * into v_row from public.tasks t where t.id = p_task_id and t.workspace_id = p_workspace_id for update;
  if not found then
    v_result := jsonb_build_object('status', 'rejected', 'reason', 'task not found');
  elsif p_kind = 'delete' and v_row.deleted_at is not null then
    v_result := jsonb_build_object('status', 'applied', 'version', v_row.version, 'noop', true);
  elsif v_row.deleted_at is not null then
    v_result := jsonb_build_object('status', 'conflict', 'server', jsonb_build_object('version', v_row.version, 'done', v_row.done, 'deleted', true, 'title', v_row.title));
  else
    if p_kind = 'toggle' then v_want := (p_payload->>'done')::boolean; end if;
    if v_row.version = p_base_version then
      if p_kind = 'toggle' then
        update public.tasks set done = v_want where id = p_task_id returning * into v_row;
      else
        update public.tasks set deleted_at = now() where id = p_task_id returning * into v_row;
      end if;
      v_result := jsonb_build_object('status', 'applied', 'version', v_row.version);
    elsif p_kind = 'toggle' and v_row.done = v_want then
      v_result := jsonb_build_object('status', 'applied', 'version', v_row.version, 'noop', true);
    else
      v_result := jsonb_build_object('status', 'conflict', 'server', jsonb_build_object('version', v_row.version, 'done', v_row.done, 'deleted', false, 'title', v_row.title));
    end if;
  end if;

  insert into public.applied_ops(op_id, user_id, kind, task_id, workspace_id, result)
  values (p_op_id, v_uid, p_kind, p_task_id, p_workspace_id, v_result);
  return v_result;
end $$;
revoke all on function public.apply_task_mutation(uuid, text, uuid, uuid, integer, jsonb) from public, anon;
grant execute on function public.apply_task_mutation(uuid, text, uuid, uuid, integer, jsonb) to authenticated;
