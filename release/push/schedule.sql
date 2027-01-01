-- Only install after secrets, gateway and private staging checks.
select cron.schedule('lifeos-push-minute','* * * * *',$job$
 with tick as (select floor(extract(epoch from now()))::bigint::text as stamp) select net.http_post(
   url:='https://ypagwdopiehvdnitkfev.supabase.co/functions/v1/push',
   headers:=jsonb_build_object('Content-Type','application/json',
    'Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='push_gateway_anon'),
    'x-worker',stamp||'.'||encode(extensions.hmac('lifeos-push:'||stamp,(select decrypted_secret from vault.decrypted_secrets where name='push_worker'),'sha256'),'hex')),
   body:='{}'::jsonb
 ) from tick where exists(select 1 from public.push_alarm where claimed is null and due between now()-interval '5 minutes' and now());
$job$);
