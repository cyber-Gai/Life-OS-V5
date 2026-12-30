-- Life OS V5 — 0007 habits, habit check-offs and calendar events (slice 2b, database layer).
-- Also fixes the "does this record already hold the requested values?" test used by retries (see section 1).

------------------------------------------------------------------ 1. exact value comparison for retries
-- Before: `row @> payload` (JSON containment). That is unsound: for arrays it means "subset" (a retry asking for [1]
-- matched a stored [1,2,3]), and for timestamps it compares text, so the same instant written two ways did not match.
-- Now: normalise the payload through the table's own column types, then require every payload key to be exactly equal.
create or replace function public.payload_matches(p_entity text, p_row jsonb, p_payload jsonb) returns boolean
language plpgsql security invoker set search_path = '' as $$
declare v_norm jsonb;
begin
  execute format('select to_jsonb(r) from jsonb_populate_record(null::public.%I, $1) r', p_entity) into v_norm using p_payload;
  return coalesce((select bool_and(p_row -> k is not distinct from v_norm -> k) from jsonb_object_keys(p_payload) k), true);
end $$;
revoke all on function public.payload_matches(text, jsonb, jsonb) from public, anon;
grant execute on function public.payload_matches(text, jsonb, jsonb) to authenticated;

------------------------------------------------------------------ 2. tables
create or replace function public.valid_weekdays(a smallint[]) returns boolean
language sql immutable set search_path = '' as $$
  select a is not null and cardinality(a) between 1 and 7 and a <@ array[0,1,2,3,4,5,6]::smallint[]
     and cardinality(a) = (select count(distinct x) from unnest(a) x)
$$;

create table public.habits (
  id uuid primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  title text not null check (length(title) between 1 and 300),
  weekdays smallint[] not null default array[0,1,2,3,4,5,6]::smallint[] check (public.valid_weekdays(weekdays)),  -- 0 = Sunday
  active boolean not null default true,
  version int not null default 1,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (id, workspace_id)
);

-- One row per habit per calendar day. The client derives the id from (habit, day), so two devices ticking the same day
-- send the identical create and the second is a harmless no-op. "Unticking" sets done=false; rows are never deleted.
create table public.habit_logs (
  id uuid primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  habit_id uuid not null,
  day date not null check (day >= date '2000-01-01'),
  done boolean not null default true,
  version int not null default 1,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (habit_id, day),
  foreign key (habit_id, workspace_id) references public.habits (id, workspace_id)
);

create table public.events (
  id uuid primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  title text not null check (length(title) between 1 and 300),
  description text not null default '' check (length(description) <= 5000),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  timezone text not null default 'UTC' check (timezone ~ '^[A-Za-z][A-Za-z0-9_+-]*(/[A-Za-z0-9_+-]+)*$' and length(timezone) <= 64),
  all_day boolean not null default false,
  recurrence text check (recurrence in ('daily','weekly','monthly')),
  recurrence_until date,
  version int not null default 1,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (id, workspace_id),
  check (ends_at >= starts_at),
  check (recurrence_until is null or recurrence is not null),
  check (recurrence_until is null or recurrence_until >= (starts_at at time zone 'UTC')::date - 1)
);
create index on public.habits (workspace_id, deleted_at);
create index on public.habit_logs (workspace_id, habit_id, day);
create index on public.events (workspace_id, deleted_at, starts_at);

-- A check-off may be for today in any timezone (up to UTC+14), never for a later day.
create or replace function public.habit_logs_day_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.day > ((now() at time zone 'UTC')::date + 1) then
    raise exception 'habit check-off for % is in the future', new.day using errcode = '22008';
  end if;
  return new;
end $$;
create trigger trg_habit_logs_day before insert on public.habit_logs for each row execute function public.habit_logs_day_guard();

------------------------------------------------------------------ 3. shared triggers, policies and least-privilege grants
-- habit_logs has no title column, so the generic audit trigger must not assume one.
create or replace function public.entity_audit() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.audit_log(workspace_id, user_id, table_name, row_id, action, detail)
  values (new.workspace_id, auth.uid(), tg_table_name, new.id,
          case when tg_op = 'INSERT' then 'create' when new.deleted_at is not null and old.deleted_at is null then 'delete' else 'update' end,
          jsonb_build_object('title', to_jsonb(new) ->> 'title', 'version', new.version));
  return new;
end $$;

do $$ declare t text; begin
  foreach t in array array['habits','habit_logs','events'] loop
    execute format('create trigger trg_%1$s_bi before insert on public.%1$I for each row execute function public.entity_before_insert()', t);
    execute format('create trigger trg_%1$s_bu before update on public.%1$I for each row execute function public.entity_before_update()', t);
    execute format('create trigger trg_%1$s_audit after insert or update on public.%1$I for each row execute function public.entity_audit()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.is_member(workspace_id))', t || '_read', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.is_member(workspace_id, true))', t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using (public.is_member(workspace_id, true)) with check (public.is_member(workspace_id, true))', t || '_update', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;
grant insert (id, workspace_id, title, weekdays, active)  on public.habits to authenticated;
grant update (title, weekdays, active, deleted_at)         on public.habits to authenticated;
grant insert (id, workspace_id, habit_id, day, done)       on public.habit_logs to authenticated;
grant update (done, deleted_at)                            on public.habit_logs to authenticated;   -- habit and day are fixed at creation
grant insert (id, workspace_id, title, description, starts_at, ends_at, timezone, all_day, recurrence, recurrence_until) on public.events to authenticated;
grant update (title, description, starts_at, ends_at, timezone, all_day, recurrence, recurrence_until, deleted_at)         on public.events to authenticated;

------------------------------------------------------------------ 4. generic mutation: new entities and the exact-match fix
create or replace function public.mutable_columns(p_entity text) returns text[]
language sql immutable set search_path = '' as $$
  select case p_entity
    when 'tasks'      then array['title','priority','due','done','project_id','milestone_id']
    when 'goals'      then array['title','description','status','target_date']
    when 'projects'   then array['title','goal_id','status','target_date']
    when 'milestones' then array['title','project_id','due','done']
    when 'habits'     then array['title','weekdays','active']
    when 'habit_logs' then array['habit_id','day','done']
    when 'events'     then array['title','description','starts_at','ends_at','timezone','all_day','recurrence','recurrence_until']
  end
$$;
create or replace function public.immutable_after_create(p_entity text) returns text[]
language sql immutable set search_path = '' as $$
  select case p_entity
    when 'milestones' then array['project_id']
    when 'habit_logs' then array['habit_id','day']
    else array[]::text[] end
$$;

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
      elsif public.payload_matches(p_entity, v_row, p_payload) then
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
    elsif p_kind = 'update' and public.payload_matches(p_entity, v_row, p_payload) then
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
revoke all on function public.apply_mutation(uuid, text, text, uuid, uuid, integer, jsonb) from public, anon;
grant execute on function public.apply_mutation(uuid, text, text, uuid, uuid, integer, jsonb) to authenticated;
