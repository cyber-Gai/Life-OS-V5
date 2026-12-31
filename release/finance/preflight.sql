-- Catalog only. Run on the dedicated Life OS project before enabling Finance.
select case when
  (select count(*) from pg_class where relnamespace='public'::regnamespace and relkind='r'
   and relrowsecurity and relname in ('workspaces','memberships','tasks','gai_memory','events','habits'))=6
  and not exists (
    select from (values ('workspaces','id','uuid'),('workspaces','owner_id','uuid'),
      ('workspaces','kind','text'),('memberships','workspace_id','uuid'),
      ('memberships','user_id','uuid'),('memberships','role','text')) v(t,c,typ)
    where not exists(select from pg_attribute where attrelid=('public.'||t)::regclass
      and attname=c and not attisdropped and format_type(atttypid,atttypmod)=typ))
  and to_regprocedure('auth.uid()') is not null
  and has_schema_privilege('authenticated','public','USAGE')
  and to_regclass('public.finance_journal') is null
  and not exists(select from pg_proc where pronamespace='public'::regnamespace
      and proname in ('finance_post','finance_snapshot'))
then 'READY' else 'STOP' end as baseline;
