import { expect,it,vi } from 'vitest';
import { searchHandler,sources } from '../../supabase/functions/search/runtime';
const env={SEARCH_ORIGIN:'https://app.invalid',SEARCH_ENABLED:'true',SEARCH_KEY:'fixture',SEARCH_CALL_MICROS:'5',
  GAI_DAILY_CALLS:'5',GAI_USER_MICROS:'20',GAI_GLOBAL_MICROS:'50',SUPABASE_ANON_KEY:'fixture',
  SUPABASE_SERVICE_ROLE_KEY:'fixture',SUPABASE_URL:'https://db.invalid'};
const user=crypto.randomUUID(),workspace=crypto.randomUUID();
function request(extra={}){
  const body=JSON.stringify({workspace,rid:crypto.randomUUID(),query:'fixture',...extra});
  return new Request(env.SEARCH_ORIGIN,{method:'POST',body,headers:{
    origin:env.SEARCH_ORIGIN,authorization:'Bearer fixture','content-length':String(body.length)}});
}
function transport(result='reserved'){
  return vi.fn(async (url:Parameters<typeof fetch>[0],init?:RequestInit)=>{
    if (String(url).endsWith('/user')) return Response.json({id:user});
    if (String(url).endsWith('/reserve_gai')) return Response.json(result);
    return Response.json({web:{results:[{url:'https://source.invalid',title:'Example',description:'<img>',extra:'private'}]}});
  });
}
it('requires a configured provider, positive budget and only an explicit bounded query',async()=>{
  const send=transport();
  for (const cfg of [{},{...env,SEARCH_KEY:''},{...env,GAI_USER_MICROS:'0'}])
    expect((await searchHandler(cfg,send)(request())).ok).toBe(false);
  for (const extra of [{query:'x'.repeat(161)},{memory:'no'},{query:'  '}])
    expect((await searchHandler(env,send)(request(extra))).status).toBe(400);
  expect(send).not.toHaveBeenCalled();
});
it.each(['forbidden','duplicate','limited'])('never searches when reservation is %s',async reason=>{
  const provider=vi.fn();
  expect((await searchHandler(env,transport(reason),provider)(request())).ok).toBe(false);
  expect(provider).not.toHaveBeenCalled();
});
it('reserves the configured ceiling, forwards only the query and returns untrusted source text',async()=>{
  const send=transport();
  const response=await searchHandler(env,send)(request());
  expect(JSON.parse(String(send.mock.calls[1][1]?.body))).toMatchObject({actor_id:user,workspace,charge:5,daily_calls:5,user_cap:20,global_cap:50});
  expect(JSON.parse(String(send.mock.calls[2][1]?.body))).toEqual({q:'fixture',count:5,text_decorations:false,result_filter:'web',safesearch:'strict'});
  expect(await response.json()).toEqual({results:[{url:'https://source.invalid/',title:'Example',snippet:'<img>'}]});
});
it('drops dangerous URLs, embedded credentials and duplicate links',()=>{
  const rows=['javascript:alert(1)','https://a:b@example.invalid','https://example.invalid','https://example.invalid/'];
  expect(sources(rows.map(url=>({url})))).toHaveLength(1);
});
it('never exceeds the shared monthly envelope even when daily config is higher',async()=>{
  const send=transport();
  await searchHandler({...env,GAI_GLOBAL_MICROS:'99999999'},send)(request());
  expect(JSON.parse(String(send.mock.calls[1][1]?.body)).global_cap*31).toBeLessThanOrEqual(3000000);
});
