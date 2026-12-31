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
