import { expect, it, vi } from 'vitest';
import { mailHandler } from '../../supabase/functions/mail/runtime';

const scope = 'https://www.googleapis.com/auth/gmail.readonly';
const env={get LIFE_OWNER_ID(){return actor}, MAIL_ENABLED:'true', MAIL_ORIGIN:'https://app.invalid', MAIL_REDIRECT:'https://app.invalid/mail-return.html',
  MAIL_CLIENT_ID:'fixture', MAIL_CLIENT_SECRET:'fixture', MAIL_KEY:btoa('x'.repeat(32)),
  SUPABASE_URL:'https://db.invalid', SUPABASE_ANON_KEY:'fixture' };
const actor = crypto.randomUUID(), workspace = crypto.randomUUID(), session = crypto.randomUUID();
function fixture() {
  const state = {owner:true,valid:true,email:'user@example.invalid',scope,revoked:false,revocationFails:false};
  const urls:URL[] = [];
  let challenge = '';
  const codes = new Set<string>();
  const send = vi.fn(async (input:Parameters<typeof fetch>[0],init?:RequestInit) => {
    const u = new URL(String(input)); urls.push(u);
    const params = init?.body as URLSearchParams;
    if (u.pathname === '/auth/v1/user') return Response.json({id:actor,email:'user@example.invalid',email_confirmed_at:'yes'},{status:state.valid?200:401});
    if (u.pathname.endsWith('/workspaces')) {
      expect(u.searchParams.get('kind')).toBe('eq.personal');
      expect(u.searchParams.get('memberships.user_id')).toBe('eq.'+actor);
      expect(u.searchParams.get('memberships.role')).toBe('eq.owner');
      return Response.json(state.owner ? [{id:u.searchParams.get('id')!.slice(3)}] : []);
    }
    if (u.pathname === '/token') {
      const code = params.get('code')!;
      if (codes.has(code)) return Response.json({},{status:400});
      codes.add(code);
      const verifier = params.get('code_verifier')!;
      challenge = Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier))).toString('base64url');
      return Response.json({access_token:'fake-access-only',scope:state.scope,token_type:'Bearer',expires_in:3600});
    }
    if (u.pathname === '/revoke') {
      state.revoked = !state.revocationFails;
      return Response.json({},{status:state.revoked ? 200 : 500});
    }
    expect(u.hostname).toBe('gmail.googleapis.com');
    expect(init?.method).toBe('GET');
    if (state.revoked) return Response.json({},{status:401});
    if (u.pathname.endsWith('/profile')) return Response.json({emailAddress:state.email});
    if (u.pathname.endsWith('/messages')) return Response.json({messages:Array.from({length:8},(_,i)=>({id:String(i)}))});
    if (u.searchParams.get('fields') === 'snippet') return Response.json({snippet:'<img> untrusted',other:'private'});
    return Response.json({payload:{headers:[{name:'Subject',value:'Hello'},{name:'From',value:'Sender'}]}});
  });
  async function call(args:object,sid=session) {
    const token = 'fixture.'+Buffer.from(JSON.stringify({session_id:sid,sub:actor})).toString('base64url')+'.fixture';
    const body = JSON.stringify({workspace,...args});
    const req = new Request('https://edge.invalid',{method:'POST',body,headers:{
      origin:env.MAIL_ORIGIN,authorization:'Bearer '+token,'content-length':String(body.length),
    }});
    const result = await mailHandler(env,send)(req);
    return {status:result.status,...await result.json()};
  }
  async function begin() {
    const {url,proof} = await call({action:'begin'});
    const params = new URL(url).searchParams;
    expect(params.get('scope')).toBe(scope);
    expect(params.get('access_type')).toBe('online');
    expect(params.get('code_challenge_method')).toBe('S256');
    return {params,finish:{action:'finish',code:'fixture',state:params.get('state'),proof}};
  }
  return {call,begin,state,urls,challenge:()=>challenge};
}

it('defaults off and rejects invalid identity, lost ownership and writes',async()=>{
  const f=fixture();
  expect((await mailHandler({})(new Request('https://edge.invalid'))).status).toBe(403);
  f.state.valid=false;
  expect((await f.call({action:'begin'})).status).toBe(401);
  f.state.valid=true; f.state.owner=false;
  expect((await f.call({action:'begin'})).status).toBe(403);
  expect((await f.call({action:'send'})).status).toBe(400);
  expect(f.urls.every(url=>url.host==='db.invalid')).toBe(true);
});
it('binds state and proof to session and workspace before exchanging a single-use code',async()=>{
  const f=fixture(), {params,finish}=await f.begin();
  expect((await f.call({...finish,state:'wrong'})).status).toBe(400);
  expect((await f.call(finish,crypto.randomUUID())).status).toBe(400);
  expect((await f.call({...finish,workspace:crypto.randomUUID()})).status).toBe(400);
  expect(f.urls.some(u=>u.pathname==='/token')).toBe(false);
  const connected=await f.call(finish);
  expect(connected.status).toBe(200);
  expect(f.challenge()).toBe(params.get('code_challenge'));
  expect(JSON.stringify(connected)).not.toContain('fake-access-only');
  expect((await f.call(finish)).status).toBe(401);
});
it.each([{email:'another@example.invalid'},{scope:'extra'}])('revokes mismatched grants',async mismatch=>{
  const f=fixture();
  Object.assign(f.state,mismatch);
  expect((await f.call((await f.begin()).finish)).status).toBe(403);
  expect(f.state.revoked).toBe(true);
});
it('bounds search and allows only a selected same-session text snippet',async()=>{
  const f=fixture(), {handle}=await f.call((await f.begin()).finish);
  const search={action:'search',handle,query:'test &maxResults=90'};
  expect((await f.call({...search,query:'x'.repeat(121)})).status).toBe(400);
  const {results}=await f.call(search);
  expect(results).toHaveLength(5);
  expect(f.urls.find(u=>u.pathname.endsWith('/messages'))?.searchParams.get('maxResults')).toBe('5');
  expect(f.urls.filter(u=>u.searchParams.get('format')==='metadata')).toHaveLength(5);
  expect(f.urls.some(u=>u.searchParams.get('fields')==='snippet')).toBe(false);
  const preview={action:'preview',handle,selection:results[0].selection};
  expect((await f.call({...preview,selection:'raw-id'})).status).toBe(400);
  expect((await f.call(preview,crypto.randomUUID())).status).toBe(400);
  expect(await f.call(preview)).toEqual({status:200,snippet:'<img> untrusted'});
  const clock=vi.spyOn(Date,'now');
  try {
    clock.mockReturnValue(Date.now()+130000);
    expect((await f.call(preview)).status).toBe(400);
  } finally { clock.mockRestore(); }
  f.state.revocationFails=true;
  expect((await f.call({action:'disconnect',handle})).status).toBe(502);
  f.state.revocationFails=false;
  expect((await f.call({action:'disconnect',handle})).status).toBe(200);
  expect((await f.call(search)).status).not.toBe(200);
});
