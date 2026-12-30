import { expect, it, vi } from 'vitest';
import { handler, parseReply } from '../../supabase/functions/gai/runtime';

const env = {
  GAI_ENABLED:'true', GAI_ORIGIN:'https://app.invalid', GAI_INPUT_BYTES:'600', GAI_OUTPUT_TOKENS:'100',
  GAI_CONTEXT_TOKENS:'1000', GAI_INPUT_NANOS:'18', GAI_OUTPUT_NANOS:'20', GAI_DAILY_CALLS:'5', GAI_USER_MICROS:'80', GAI_GLOBAL_MICROS:'200',
  GAI_KEY:'fixture', GAI_CHAT_URL:'https://fake.invalid/chat', GAI_MODEL:'fake',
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
    return Response.json({ choices:[{ message:{ content:'{"text":"FAKE PROVIDER"}' } }] });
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
  expect(body(1)).toMatchObject({ actor_id:id, charge:20, daily_calls:5, user_cap:80, global_cap:200 });
  expect(body(2).max_tokens).toBe(100);
  expect(body(2).messages[1]).toEqual({ role:'user',content:'test' });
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
