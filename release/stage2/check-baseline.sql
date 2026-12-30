-- Catalog only. Run as the project administrator with the default search path.
-- Any result except READY means stop. Normalizes CRLF in stored function definitions.
with fingerprint as (
with t as (select * from pg_class where relnamespace='public'::regnamespace and relkind='r'),
p as (select * from pg_proc where pronamespace='public'::regnamespace and prokind='f' and not exists (select from pg_depend d where d.objid=pg_proc.oid and d.classid='pg_proc'::regclass and d.deptype='e')),
items as (
select 'columns' k, t.relname::text n,concat_ws('|',a.attnum,a.attname,format_type(a.atttypid,a.atttypmod),a.attnotnull,a.attidentity,a.attgenerated,pg_get_expr(d.adbin,d.adrelid)) v from t join pg_attribute a on a.attrelid=t.oid left join pg_attrdef d on d.adrelid=t.oid and d.adnum=a.attnum where a.attnum>0 and not a.attisdropped
union all select 'constraints',relname,concat_ws('|',conname,convalidated,pg_get_constraintdef(c.oid)) from t join pg_constraint c on conrelid=t.oid where contype<>'n'
union all select 'indexes',relname,pg_get_indexdef(indexrelid) from t join pg_index on indrelid=t.oid
union all select 'rls',relname,concat_ws('|',relrowsecurity,relforcerowsecurity) from t
union all select 'policies',tablename,concat_ws('|',policyname,permissive,roles,cmd,qual,with_check) from pg_policies where schemaname='public'
union all select 'triggers',relname,concat_ws('|',tgenabled,pg_get_triggerdef(g.oid)) from t join pg_trigger g on tgrelid=t.oid where not tgisinternal
union all select 'grants',relname,concat_ws('|',r,s,has_table_privilege(r,t.oid,s)) from t cross join unnest(array['anon','authenticated']) r cross join unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','TRIGGER','REFERENCES']) s
union all select 'column_grants',relname,concat_ws('|',r,a.attname,s,has_column_privilege(r,t.oid,a.attnum,s)) from t join pg_attribute a on a.attrelid=t.oid cross join unnest(array['anon','authenticated']) r cross join unnest(array['SELECT','INSERT','UPDATE','REFERENCES']) s where a.attnum>0 and not a.attisdropped
union all select 'signatures',proname,concat_ws('|',pg_get_function_arguments(oid),pg_get_function_result(oid),prosecdef,provolatile,proconfig,has_function_privilege('anon',oid,'execute'),has_function_privilege('authenticated',oid,'execute')) from p
union all select 'functions',proname,replace(pg_get_functiondef(oid),chr(13),'') from p
) select encode(sha256(convert_to(string_agg(json_build_array(k,n,v)::text,chr(10) order by k collate "C",n collate "C",v collate "C"),'UTF8')),'hex') as signature from items
)
select case when signature='665c5c156ef2a84f3d34dc6b5a481f8a651cee7172907771d2f55f0dd63f1a8b'
  and current_setting('server_version_num')::int / 10000 = 17
  and to_regclass('public.gai_memory') is null
  and to_regclass('public.gai_reservations') is null
  and to_regclass('public.gai_reservations_day') is null
  and has_schema_privilege('authenticated','public','usage')
  and has_schema_privilege('service_role','public','usage')
  then 'READY' else 'STOP' end as baseline
from fingerprint;
