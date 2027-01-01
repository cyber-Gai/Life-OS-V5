import { expect, it, vi } from 'vitest';
import { handler, parseReply } from '../../supabase/functions/gai/runtime';

const env={get LIFE_OWNER_ID(){return id},
  GAI_ENABLED:'true', GAI_ORIGIN:'https://app.invalid', GAI_INPUT_BYTES:'600', GAI_OUTPUT_TOKENS:'100',
  GAI_PROVIDER:'openai-responses', GAI_DAILY_CALLS:'5', GAI_USER_MICROS:'50000', GAI_GLOBAL_MICROS:'3000000',
  GAI_KEY:'fixture',
  SUPABASE_URL:'https://fixture.invalid', SUPABASE_ANON_KEY:'fixture', SUPABASE_SERVICE_ROLE_KEY:'fixture',
};
const id = crypto.randomUUID();
const request = (extra = {}, auth = 'Bearer fixture', signal?: AbortSignal) => {
  const body = JSON.stringify({ message:'test', workspace: crypto.randomUUID(), rid: crypto.randomUUID(), ...extra });
  return new Request('https://fixture.invalid', { method:'POST', body, signal,
    headers:{ origin:env.GAI_ORIGIN, authorization:auth, 'content-length':String(body.length) } });
};
function mock(result = 'reserved', valid = true) {
  return vi.fn(async (url: Parameters<typeof fetch>[0], init?: RequestInit) => {
    if (String(url).endsWith('/user')) return Response.json({ id }, { status:valid ? 200 : 401 });
    if (String(url).endsWith('/reserve_gai')) return Response.json(result);
    return Response.json({ status:'completed',output:[{type:'message',content:[{type:'output_text',text:'{"text":"FAKE PROVIDER"}'}]}] });
  });
}
it('fails closed before any network calls', async () => {
  const send = mock();
  expect((await handler({},send)(request())).status).toBe(403);
  expect((await handler({...env,GAI_GLOBAL_MICROS:'0'},send)(request())).status).toBe(503);
  const run = handler(env,send);
  expect((await run(request({},''))).status).toBe(401);
  expect((await run(request({actor_id:id}))).status).toBe(400);
  expect((await run(request({message:'漢'.repeat(200)}))).status).toBe(400);
  expect((await run(request({},undefined,AbortSignal.abort()))).ok).toBe(false);
  expect(send).not.toHaveBeenCalled();
});
it.each([['invalid',401],['forbidden',403],['duplicate',409],['limited',429]] as const)(
  'blocks %s before generation', async (reason,status) => {
    const generate = vi.fn();
    expect((await handler(env,mock(reason,reason !== 'invalid'),generate)(request())).status).toBe(status);
    expect(generate).not.toHaveBeenCalled();
  });
it('uses verified identity, configured caps and only prompt content with the fake provider', async () => {
  const send = mock();
  expect(await (await handler(env,send)(request())).json()).toEqual({ text:'FAKE PROVIDER' });
  const body = (i:number) => JSON.parse(String(send.mock.calls[i][1]?.body));
  expect(body(1)).toMatchObject({ actor_id:id, charge:1074, daily_calls:5, user_cap:50000, global_cap:96774 });
  expect(body(2)).toMatchObject({model:'gpt-6-luna',max_output_tokens:100,input:'test',store:false,service_tier:'default'});
  expect(JSON.stringify(body(2))).not.toContain(id);
});
it('allows only title-only proposals', () => {
  expect(parseReply('{"entity":"tasks","title":"Read"}').draft?.title).toBe('Read');
  for (const entity of ['delete','mail','calendar','projects'])
    expect(() => parseReply(JSON.stringify({entity,title:'X'}))).toThrow();
  expect(() => parseReply('{"entity":"goals","title":"x","workspace":"other"}')).toThrow();
});
it('keeps a reservation on cancellation and suppresses late replies', async () => {
  const controller = new AbortController();
  const send = mock();
  const generate = vi.fn(async () => {
    controller.abort();
    return '{"entity":"tasks","title":"Late"}';
  });
  const response = await handler(env,send,generate)(request({},undefined,controller.signal));
  expect(response.ok).toBe(false);
  expect(await response.json()).toEqual({});
  expect(send).toHaveBeenCalledTimes(2);
  expect(generate).toHaveBeenCalledOnce();
});

it('resolves the chosen revision using caller permissions and denies stale memory before billing', async () => {
  const workspace = crypto.randomUUID(), memory = crypto.randomUUID();
  const send = mock();
  const generate = vi.fn(async (prompt:string) => '{"text":"FAKE PROVIDER"}');
  const run = handler(env,send,generate);
  const user = () => Response.json({id});
  send.mockResolvedValueOnce(user()).mockResolvedValueOnce(Response.json([]));
  expect((await run(request({workspace,memory}))).status).toBe(409);
  expect(send).toHaveBeenCalledTimes(2);
  expect(generate).not.toHaveBeenCalled();
  const [url,init] = send.mock.calls[1];
  expect(new Headers(init?.headers).get('authorization')).toBe('Bearer fixture');
  expect(String(url)).toContain('workspace_id=eq.' + workspace);
  expect(String(url)).toContain('actor=eq.' + id);
  expect(String(url)).toContain('revision=eq.' + memory);
  send.mockResolvedValueOnce(user()).mockResolvedValueOnce(Response.json([{note:'Prefer mornings'}]));
  expect((await run(request({workspace,memory}))).ok).toBe(true);
  expect(JSON.parse(generate.mock.calls[0][0])).toEqual({backgroundOnly:'Prefer mornings',message:'test'});
});

it('requires explicit Sol, never accepts price overrides and caps every month',async()=>{
  const send=mock();
  const run=handler(env,send);
  for(const body of [{sol:'true'},{model:'sol'},{global_cap:10000000}])expect((await run(request(body))).status).toBe(400);
  expect(send).not.toHaveBeenCalled();
  expect((await run(request({sol:true}))).status).toBe(200);
  const reservation=JSON.parse(String(send.mock.calls[1][1]?.body));
  expect(reservation.charge).toBe(21480);
  expect(reservation.global_cap*31).toBeLessThanOrEqual(3000000);
  const sent=JSON.parse(String(send.mock.calls[2][1]?.body));
  expect(sent.model).toBe('gpt-6.2-sol');
  expect(sent.reasoning).toBeUndefined();
  expect(sent.tools).toBeUndefined();
});
it('fails closed for missing or different owner before reserving',async()=>{
  for(const LIFE_OWNER_ID of [undefined,crypto.randomUUID()]){
    const send=mock();
    expect((await handler({...env,LIFE_OWNER_ID},send)(request())).status).toBe(403);
    expect(send).toHaveBeenCalledTimes(1);
  }
});

const ai={...env,GAI_INPUT_BYTES:'4096',GAI_OUTPUT_TOKENS:'512'};
const organize={message:'Buy seeds tomorrow\nI spent GHS 12 today',organize:true,finance:true};
const fakeSorted={items:[{kind:'Task',quote:'Buy seeds tomorrow'},{kind:'Expense',quote:'I spent GHS 12 today'}]};
it.each([false,true])('uses strict Responses proposal schema with Sol=%s',async sol=>{
 const send=mock();
 send.mockResolvedValueOnce(Response.json({id})).mockResolvedValueOnce(Response.json('reserved')).mockResolvedValueOnce(Response.json({status:'completed',output:[{type:'reasoning'},{type:'message',content:[{type:'output_text',text:JSON.stringify(fakeSorted)}]}]}));
 const res=await handler(ai,send)(request({...organize,...(sol?{sol}: {})}));
 expect(await res.json()).toEqual(fakeSorted);
 const body=(n:number)=>JSON.parse(String(send.mock.calls[n][1]?.body));
 expect(body(1).charge).toBe(sol?25600:1280);
 expect(body(2)).toMatchObject({model:sol?'gpt-6.2-sol':'gpt-6-luna',store:false,service_tier:'default',max_output_tokens:512,input:organize.message,text:{format:{strict:true,type:'json_schema',schema:{additionalProperties:false}}}});
 expect(body(2).tools).toBeUndefined();
 expect(send).toHaveBeenCalledTimes(3);
});
it('blocks sensitive text, unrelated context and missing financial consent before transport',async()=>{
 const send=mock();
 for(const edit of [{finance:false},{memory:crypto.randomUUID()},{items:[]},{message:'OTP 1234'},{message:'Payment received for GHS 10'},{message:'name@example.invalid'},{message:'x'.repeat(901)}])
 expect((await handler(ai,send)(request({...organize,...edit}))).status).toBe(400);
 expect(send).not.toHaveBeenCalled();
});
it('rejects refusal, incomplete generation and provider timeout without retry',async()=>{
 for(const reply of [{status:'completed',output:[{type:'message',content:[{type:'refusal',refusal:'no'}]}]},{status:'incomplete'},null]){
 const send=mock().mockResolvedValueOnce(Response.json({id})).mockResolvedValueOnce(Response.json('reserved'));
 if(reply)send.mockResolvedValueOnce(Response.json(reply));else send.mockRejectedValueOnce(new DOMException('fixture','TimeoutError'));
 expect((await handler(ai,send)(request(organize))).status).toBe(502);
 expect(send).toHaveBeenCalledTimes(3);
 }
});
it('rejects ungrounded proposals and attempted target injection at the edge',async()=>{
 for(const edit of [{quote:'Buy seeds today'},{amount:1},{workspace:id},{kind:'delete'},{quote:'Buy seeds tomorrow and tomorrow'}]){
 const generate=async()=>JSON.stringify({items:[{...fakeSorted.items[0],...edit},fakeSorted.items[1]]});
 expect((await handler(ai,mock(),generate)(request(organize))).status).toBe(502);
 }
});

const pair=[{role:'user',content:'How do I start painting?'},{role:'assistant',content:'Try a pencil sketch.'}];
it('reserves once for the bounded role-labelled conversation and current message',async()=>{
  const send=mock(),context=[...pair,...pair,...pair];
  expect((await handler(ai,send)(request({message:'Why?',context}))).status).toBe(200);
  expect(send).toHaveBeenCalledTimes(3);
  expect(JSON.parse(String(send.mock.calls[1][1]?.body))).toMatchObject({charge:1280,global_cap:96774});
  expect(JSON.parse(String(send.mock.calls[2][1]?.body))).toMatchObject({store:false,input:[...context,{role:'user',content:'Why?'}]});
  const limited=mock('limited');
  expect((await handler(ai,limited)(request({context}))).status).toBe(429);
  expect(limited).toHaveBeenCalledTimes(2);
});
it('rejects mixed modes, unsafe context and total size before reservation',async()=>{
 const send=mock(),run=handler(ai,send);
 for(const edit of [{context:[...pair,...pair,...pair,...pair]},{context:pair,sol:true},{context:pair,memory:id},
   {context:[{role:'system',content:'test'},pair[1]]},{context:pair.slice(1)},{context:pair,message:'OTP 1234'}]){
    expect((await run(request(edit))).status).toBe(400);
 }
 for(const content of ['Private records','GHS 20','my email','her diagnosis','Calendar event','sk-fictional','my tasks','my bank']){
   expect((await run(request({context:[pair[0],{role:'assistant',content}]}))).status).toBe(400);
 }
 expect((await handler(env,send)(request({context:[...pair,...pair,...pair]}))).status).toBe(413);
 expect(send).not.toHaveBeenCalled();
});

it('returns fixed failure categories with no provider details or retry', async()=>{
 const warn=vi.spyOn(console,'warn').mockImplementation(()=>{});
 try{
   for(const [category,response] of [
     ['provider',new Response('sensitive',{status:403})],
     ['incomplete',Response.json({status:'incomplete'})],
     ['format',Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text:'sensitive'}]}]})],
     ['refusal',Response.json({status:'completed',output:[{type:'message',content:[{type:'refusal',refusal:'sensitive'}]}]})]
   ] as const){
     const send=mock();
     send.mockResolvedValueOnce(Response.json({id})).mockResolvedValueOnce(Response.json('reserved')).mockResolvedValueOnce(response);
     const result=await handler(ai,send)(request());
     expect(result.status).toBe(502);
     expect(await result.json()).toEqual({category});
     expect(warn).toHaveBeenLastCalledWith('luna',category,category==='provider'?403:0);
     expect(send).toHaveBeenCalledTimes(3);
   }
 }finally{warn.mockRestore()}
});

it('accepts only bounded labels for explicitly selected lines; no other context or model choice',async()=>{
 const send=mock(),body={classify:true,message:'Start classes next term\nTry stretching'};
 for(const edit of [{message:'payroll account'},{message:'calendar meeting'},{context:pair},{memory:id},{sol:true},{message:'journal@example.invalid'}]){
   expect((await handler(ai,send)(request({...body,...edit}))).status).toBe(400);
 }
 expect(send).not.toHaveBeenCalled();
 const labels=['study','habit'];
 send.mockResolvedValueOnce(Response.json({id})).mockResolvedValueOnce(Response.json('reserved')).mockResolvedValueOnce(Response.json({
  status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({labels})}]}]}));
 expect(await (await handler(ai,send)(request(body))).json()).toEqual({labels});
 expect(JSON.parse(String(send.mock.calls[1][1]?.body)).charge).toBe(1280);
 expect(JSON.parse(String(send.mock.calls[2][1]?.body))).toMatchObject({input:body.message,store:false,model:'gpt-6-luna',text:{format:{strict:true}}});
 for(const value of [{labels:['study']},{labels,workspace:id},{labels:['study','execute']}]){
   expect((await handler(ai,mock(),async()=>JSON.stringify(value))(request(body))).status).toBe(502);
 }
});
