import { expect, it, vi } from 'vitest';
import { calendarHandler } from '../../supabase/functions/calendar/runtime';
import { mailHandler } from '../../supabase/functions/mail/runtime';
import { dayBounds } from '../../src/lib/dates';

const origin='https://app.invalid', workspace=crypto.randomUUID(), actor=crypto.randomUUID();
const env={get LIFE_OWNER_ID(){return actor},CALENDAR_ENABLED:'true',CALENDAR_CLIENT_ID:'calendar-fixture',CALENDAR_CLIENT_SECRET:'fixture',
  CALENDAR_REDIRECT:origin+'/calendar-return.html',CALENDAR_ORIGIN:origin,CALENDAR_KEY:btoa('c'.repeat(32)),
  SUPABASE_ANON_KEY:'fixture',SUPABASE_URL:'https://db.invalid'};
const scopes=['calendar.events.owned.readonly','calendar.calendarlist.readonly'].map(x=>'https://www.googleapis.com/auth/'+x).join(' ');
function setup() {
  const state={scope:scopes,owner:true,personal:true,email:'user@example.invalid',revoked:false};
  const urls:URL[]=[];
  const send=vi.fn(async(input:Parameters<typeof fetch>[0],init?:RequestInit)=>{
    const u=new URL(String(input));urls.push(u);
    if(u.pathname.endsWith('/user')) return Response.json({id:actor,email:'user@example.invalid',email_confirmed_at:'yes'});
    if(u.pathname.endsWith('/workspaces')) return Response.json(state.owner&&(state.personal||u.searchParams.get('kind')!=='eq.personal')?[{id:u.searchParams.get('id')?.slice(3)}]:[]);
    if(u.pathname==='/token') return Response.json({access_token:'fake',scope:state.scope,expires_in:3600,token_type:'Bearer'});
    if(u.pathname==='/revoke'){state.revoked=true;return Response.json({});}
    expect(init?.method).toBe('GET');
    expect(u.host).toBe('www.googleapis.com');
    if(u.pathname.endsWith('/calendarList')) return Response.json({items:[
      {primary:true,id:state.email,summary:'Personal',accessRole:'owner'},
      {id:'other@example.invalid',summary:'Other',accessRole:'reader'}]});
    const start=u.searchParams.get('timeMin'),end=u.searchParams.get('timeMax');
    return Response.json({items:[
      {summary:'<img> Meeting',start:{dateTime:start},end:{dateTime:end},attendees:['private']},
      {summary:'Holiday',start:{date:'2026-04-05'},end:{date:'2026-04-06'}},
    ],nextPageToken:'more'});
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
  return {state,send,urls,call,connect};
}
it('fails closed on shared secrets, denied workspace and unrelated scopes',async()=>{
  const f=setup();
  expect((await f.call({action:'begin'},calendarHandler({},f.send))).status).toBe(403);
  expect((await f.call({action:'begin'},calendarHandler({...env,MAIL_KEY:env.CALENDAR_KEY},f.send))).status).toBe(503);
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
  const {calendars,handle}=await f.connect();
  expect(calendars).toHaveLength(1);
  expect(f.urls.some(u=>u.pathname.endsWith('/events'))).toBe(false);
  const start=new Date().toISOString(),end=new Date(Date.now()+25*3600000).toISOString();
  const req={action:'events',selection:calendars[0].selection,handle,start,end};
  expect((await f.call({...req,selection:'primary'})).status).toBe(400);
  expect((await f.call({...req,workspace:crypto.randomUUID()})).status).toBe(400);
  expect((await f.call({...req,end:new Date(Date.now()+27*3600000).toISOString()})).status).toBe(400);
  expect((await f.call({...req,action:'insert'})).status).toBe(400);
  const result=await f.call(req);
  expect(result.limited).toBe(true);
  expect(result.events[1]).toEqual({title:'Holiday',start:'2026-04-05',end:'2026-04-06',allDay:true});
  expect(JSON.stringify(result)).not.toContain('private');
  const u=f.urls[f.urls.length-1];
  expect(u.searchParams.get('maxResults')).toBe('25');
  expect(u.searchParams.get('fields')).not.toContain('attendees');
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
