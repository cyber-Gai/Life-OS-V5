import { expect, it, vi } from 'vitest';
import { calendarHandler } from '../../supabase/functions/calendar/runtime';
import { mailHandler } from '../../supabase/functions/mail/runtime';
import { dayBounds } from '../../src/lib/dates';

const origin='https://app.invalid', workspace=crypto.randomUUID(), actor=crypto.randomUUID();
const env={get LIFE_OWNER_ID(){return actor},CALENDAR_ENABLED:'true',CALENDAR_CLIENT_ID:'calendar-fixture',CALENDAR_CLIENT_SECRET:'fixture',
  CALENDAR_REDIRECT:origin+'/calendar-return.html',CALENDAR_ORIGIN:origin,CALENDAR_KEY:btoa('c'.repeat(32)),
  SUPABASE_ANON_KEY:'fixture',SUPABASE_URL:'https://db.invalid'};
const scopes=['calendar.events.readonly','userinfo.email'].map(x=>'https://www.googleapis.com/auth/'+x).join(' ');
function setup() {
  const state={verified:true,refresh:false,scope:scopes,owner:true,personal:true,mode:"json",email:'user@example.invalid',revoked:false};
  const urls:URL[]=[];
  const calls:any[]=[];
  const day=new Date(Date.now()).toISOString().slice(0,10);
  const next=new Date(Date.now()+86400000).toISOString().slice(0,10);
  const send=vi.fn(async(input:Parameters<typeof fetch>[0],init?:RequestInit)=>{
    const u=new URL(String(input));urls.push(u);
    if(u.pathname.endsWith('/user')) return Response.json({id:actor,email:'user@example.invalid',email_confirmed_at:'yes'});
    if(u.pathname.endsWith('/workspaces')) return Response.json(state.owner&&(state.personal||u.searchParams.get('kind')!=='eq.personal')?[{id:u.searchParams.get('id')?.slice(3)}]:[]);
    if(u.pathname==='/token') return Response.json({...state.refresh?{refresh_token:'fake'}:{},access_token:'fake',scope:state.scope,expires_in:3600,token_type:'Bearer'});
    if(u.pathname==='/revoke'){state.revoked=true;return Response.json({});}
    if(u.href==='https://www.googleapis.com/oauth2/v2/userinfo?fields=email,verified_email')
      return Response.json({verified_email:state.verified,email:state.email});
    expect(u.href).toBe('https://calendarmcp.googleapis.com/mcp/v1self');
    expect(init?.method).toBe('POST');
    const rpc=JSON.parse(String(init?.body));calls.push(rpc);
    if(state.mode===rpc.method)return new Response('private fixture',{status:403});
    const wrap=(result:object)=>({jsonrpc:'2.0',id:rpc.id,result});
    if(rpc.method==='initialize')return Response.json(wrap({protocolVersion:'2025-06-18',capabilities:{tools:{}}}),{headers:{'Mcp-Session-Id':'fixture'}});
    const headers=new Headers(init?.headers);
    expect(headers.get('Mcp-Session-Id')).toBe('fixture');
    expect(headers.get('MCP-Protocol-Version')).toBe('2025-06-18');
    if(rpc.method==='notifications/initialized')return new Response(null,{status:202});
    const page={accessRole:state.mode==='shared'?'reader':'owner',events:[
      {summary:'<img> Meeting',start:{dateTime:day+'T08:00:00Z'},end:{dateTime:day+'T09:00:00Z'},attendees:['private']},
      {summary:'Holiday',start:{date:day},end:{date:next}},
      {summary:'Midnight',start:{dateTime:day+'T23:45:00Z'},end:{dateTime:next+'T00:30:00Z'}},
      {summary:'private',start:{dateTime:next+'T00:00:00Z'},end:{dateTime:next+'T01:00:00Z'}},
      {summary:'private',start:{date:next},end:{date:'2099-12-31'}},
      {summary:'private',status:'cancelled',start:{date:day},end:{date:next}}
    ],nextPageToken:'more'};
    if(state.mode==='sse')return new Response('data: '+JSON.stringify(wrap({content:[{type:'text',text:JSON.stringify(page)}]}))+'\n\n',{headers:{'Content-Type':'text/event-stream'}});
    if(state.mode==='approval')return Response.json({jsonrpc:'2.0',id:3,method:'elicitation/create'});
    return Response.json(wrap({structuredContent:page}));
  });
  const token='fixture.'+Buffer.from(JSON.stringify({sub:actor,session_id:crypto.randomUUID()})).toString('base64url')+'.fixture';
  const call=async(args:object,handler=calendarHandler(env,send))=>{
    const body=JSON.stringify({workspace,...args});
    const r=await handler(new Request(origin,{method:'POST',body,headers:{authorization:'Bearer '+token,
      origin,'content-length':String(body.length)}}));
    return {status:r.status,...await r.json()};
  };
  async function connect(){
    const {url,proof}=await call({action:'begin'});
    const p=new URL(url).searchParams;
    expect(p.get('scope')!.split(' ').sort()).toEqual(scopes.split(' ').sort());
    return call({action:'finish',proof,state:p.get('state'),code:'fixture'});
  }
  return {state,send,urls,call,connect,calls,day,next};
}
it('fails closed on shared secrets, denied workspace and unrelated scopes',async()=>{
  const f=setup();
  expect((await f.call({action:'begin'},calendarHandler({},f.send))).status).toBe(403);
  expect((await f.call({action:'begin'},calendarHandler({...env,MAIL_KEY:env.CALENDAR_KEY},f.send))).status).toBe(503);
  f.state.scope='https://www.googleapis.com/auth/calendar';
  expect((await f.connect()).status).toBe(403);
  f.state.owner=false;
  expect((await f.call({action:'begin'})).status).toBe(403);
  f.state.owner=true;f.state.scope='https://www.googleapis.com/auth/gmail.readonly';
  expect((await f.connect()).status).toBe(403);
  expect(f.state.revoked).toBe(true);
});
it('rejects a different calendar owner',async()=>{
  const f=setup();f.state.email='other@example.invalid';
  expect((await f.connect()).status).toBe(403);
  expect(f.state.revoked).toBe(true);
});
it('uses only explicit, bounded read-only previews and never accepts a Calendar handle for Gmail',async()=>{
  const f=setup();
  const {handle,until}=await f.connect();
  expect(until-Date.now()).toBeLessThanOrEqual(900000);
  expect(f.calls).toHaveLength(0);
  const req={action:'events',day:f.day,handle};
  for(const edit of [{selection:'primary'},{calendarId:'shared'},{workspace:crypto.randomUUID()},{day:'2099-01-01'},{action:'insert'},{day:'2026-02-30'},{name:'list_calendars'}])
    expect((await f.call({...req,...edit})).status).toBe(400);
  expect(f.calls).toHaveLength(0);
  const result=await f.call(req);
  expect(result.limited).toBe(true);
  expect(result.events).toHaveLength(3);
  expect(result.events[1]).toEqual({title:'Holiday',start:f.day,end:f.next,allDay:true});
  expect(JSON.stringify(result)).not.toContain('private');
  expect(f.calls.map(c=>c.method)).toEqual(['initialize','notifications/initialized','tools/call']);
  expect(f.calls[2].params).toEqual({name:'list_events',arguments:{startTime:f.day+'T00:00:00',endTime:f.next+'T00:00:00',timeZone:'Africa/Accra',pageSize:25,orderBy:'startTime',eventType:['DEFAULT','OUT_OF_OFFICE','FOCUS_TIME']}});
  f.state.mode='sse';
  expect((await f.call(req)).events).toEqual(result.events);
  for(const [mode,category] of Object.entries({'initialize':'preview_initialize','notifications/initialized':'preview_ack','tools/call':'preview_tool',shared:'preview_format'})){
    f.state.mode=mode;
    expect(await f.call(req)).toEqual({status:400,category});
  }
  for(const mode of ['shared','approval']){f.state.mode=mode;expect((await f.call(req)).status).toBe(400)}
  const mail=mailHandler({...env,MAIL_ENABLED:'true',MAIL_ORIGIN:origin,MAIL_KEY:btoa('m'.repeat(32)),
    MAIL_REDIRECT:origin+'/mail-return.html',MAIL_CLIENT_ID:'mail',MAIL_CLIENT_SECRET:'mail'},f.send);
  expect((await f.call({action:'disconnect',handle},mail)).status).toBe(400);
  expect(f.state.revoked).toBe(false);
  expect((await f.call({action:'disconnect',handle})).status).toBe(200);
  expect(f.state.revoked).toBe(true);
});
it('uses local days across daylight saving changes',()=>{
  for(const [day,hours] of [['2026-03-08',23],['2026-11-01',25]] as const){
    const [start,end]=dayBounds(day,'America/New_York');
    expect(end-start).toBe(hours*3600000);
  }
});
it('denies an owned non-Personal workspace and a different authenticated user before consent',async()=>{
  const f=setup();
  f.state.personal=false;
  expect((await f.call({action:'begin'})).status).toBe(403);
  f.state.personal=true;
  expect((await f.call({action:'begin'},calendarHandler({...env,LIFE_OWNER_ID:crypto.randomUUID()},f.send))).status).toBe(403);
});
it('rejects a shared encryption key on the mail side too',async()=>{
 const f=setup();
 const mail=mailHandler({...env,MAIL_ENABLED:'true',MAIL_ORIGIN:origin,MAIL_KEY:env.CALENDAR_KEY,
   MAIL_REDIRECT:origin+'/mail-return.html',MAIL_CLIENT_ID:'mail',MAIL_CLIENT_SECRET:'mail'},f.send);
 expect((await f.call({action:'begin'},mail)).status).toBe(503);
});

it('previews the Ghana day across midnight without using device time',async()=>{
 const clock=vi.spyOn(Date,'now').mockReturnValue(Date.parse('2027-01-04T00:15:00Z'));
 try{
   const f=setup(),{handle}=await f.connect();
   const result=await f.call({action:'events',handle,day:'2027-01-04'});
   expect(result.events.map((e:{start:string})=>e.start)).toEqual(['2027-01-04T08:00:00.000Z','2027-01-04','2027-01-04T23:45:00.000Z']);
   expect(result.events[2].end).toBe('2027-01-05T00:30:00.000Z');
 }finally{clock.mockRestore()}
});

it('accepts equivalent email aliases and optional OpenID without widening the request',async()=>{
  const events=scopes.split(' ')[0];
  for(const scope of [scopes+' openid','openid email '+events,'email '+scopes,events+' email']){
    const f=setup();f.state.scope=scope;
    const r=await f.connect();
    expect(r.status).toBe(200);
    expect(r.until).toBeLessThanOrEqual(Date.now()+900000);
  }
});
it('revokes invalid grants and returns only fixed failure categories',async()=>{
  for(const [change,category] of [
    [{scope:scopes+' profile'},'grant_permissions'],
    [{scope:scopes+' https://www.googleapis.com/auth/calendar'},'grant_permissions'],
    [{scope:scopes.split(' ')[0]+' openid'},'grant_permissions'],
    [{scope:'openid email'},'grant_permissions'],
    [{refresh:true},'grant_metadata'],
    [{verified:false},'identity_match'],
    [{email:'other@example.invalid'},'identity_match']
  ] as const){
    const f=setup();Object.assign(f.state,change);
    expect(await f.connect()).toEqual({status:403,category});
    expect(f.state.revoked).toBe(true);
    expect(f.calls).toHaveLength(0);
  }
});
