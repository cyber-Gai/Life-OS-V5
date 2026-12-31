type Env = Record<string,string|undefined>;
const mailScope = 'https://www.googleapis.com/auth/gmail.readonly';
const gmail = 'https://gmail.googleapis.com/gmail/v1/users/me/';
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const encode = (s:string) => new TextEncoder().encode(s);
const random = (n:number) => crypto.getRandomValues(new Uint8Array(n));
const base = (bytes:Uint8Array) => btoa(String.fromCharCode(...bytes)).split('+').join('-').split('/').join('_').replace(/=+$/,'');
const decode = (s:string) => Uint8Array.from(atob(s.split('-').join('+').split('_').join('/')),c=>c.charCodeAt(0));
const clean = (s:unknown,n:number) => typeof s === 'string'
  ? s.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,' ').trim().slice(0,n) : '';

const calendarScope = ['calendar.calendarlist.readonly','calendar.events.owned.readonly']
  .map(s => 'https://www.googleapis.com/auth/' + s).join(' ');
const calendarAPI = 'https://www.googleapis.com/calendar/v3/';

export function googleHandler(kind:'calendar'|'mail', env:Env, send = fetch) {
  const calendar = kind === 'calendar';
  const scope = calendar ? calendarScope : mailScope;
  const get = (key:string) => env[kind.toUpperCase() + '_' + key];
  const origin = get('ORIGIN');
  return async (req:Request) => {
    const respond = (status:number, body:unknown = {}) => Response.json(body,{status,headers:{
      'Cache-Control':'no-store', 'Access-Control-Allow-Origin':origin || 'null',
      'Access-Control-Allow-Methods':'POST', 'Access-Control-Allow-Headers':'authorization,apikey,content-type,x-client-info',
    }});
    if (get('ENABLED') !== 'true' || !origin || req.headers.get('origin') !== origin)
      return respond(403);
    if (req.method === 'OPTIONS') return respond(200);
    if (req.method !== 'POST') return respond(405);
    const auth = req.headers.get('authorization');
    if (!auth || !/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/.test(auth)) return respond(401);
    const size = Number(req.headers.get('content-length'));
    if (!(size > 0 && size <= 16384)) return respond(413);
    const b = await req.json().catch(()=>null);
    const action = b?.action;
    const shapes = new Map([
      ['begin','action,workspace'], ['finish','action,code,proof,state,workspace'],

      ['disconnect','action,handle,workspace'],
    ]);
    if (calendar) shapes.set('events','action,end,handle,selection,start,workspace');
    else {
      shapes.set('search','action,handle,query,workspace');
      shapes.set('preview','action,handle,selection,workspace');
    }
    if (!b || shapes.get(action) !== Object.keys(b).sort().join(',') ||
        !Object.values(b).every(v=>typeof v === 'string' && v.length) || !uuid.test(b.workspace)) return respond(400);
    const client_id=get('CLIENT_ID'), client_secret=get('CLIENT_SECRET'), redirect_uri=get('REDIRECT'), keyMaterial=get('KEY');
    const {SUPABASE_URL:db,SUPABASE_ANON_KEY:apikey} = env;
    const other = calendar ? 'MAIL_' : 'CALENDAR_';
    if (client_id === env[other+'CLIENT_ID'] || keyMaterial === env[other+'KEY'] ||
        client_secret === env[other+'CLIENT_SECRET']) return respond(503);
    if (!client_id || !client_secret || !redirect_uri || !keyMaterial || !db || !apikey) return respond(503);
    try {
      const callback = new URL(redirect_uri);
      if (callback.protocol !== 'https:' || callback.origin !== origin ||
          !callback.pathname.endsWith('/'+kind+'-return.html') || callback.search || callback.hash) return respond(503);
      const signal = AbortSignal.any([req.signal,AbortSignal.timeout(18000)]);
      const call = (url:string, init:RequestInit) => send(url,{...init,signal,redirect:'error',cache:'no-store'});
      const headers = {Authorization:auth,apikey};
      const who = await call(db + '/auth/v1/user',{headers});
      if (!who.ok) return respond(401);
      const user = await who.json();
      // The auth service has validated this exact bearer. Only now read its session identifier.
      const claims = JSON.parse(new TextDecoder().decode(decode(auth.split('.')[1])));
      if (!user.email_confirmed_at || !user.email || !uuid.test(user.id) || claims.sub !== user.id ||
          !uuid.test(claims.session_id)) return respond(401);
      if (user.id !== env.LIFE_OWNER_ID) return respond(403);
      const ownership = await call(db + '/rest/v1/workspaces?select=id,memberships!inner(user_id,role)' +
        (calendar ? '&kind=eq.personal' : '') + '&id=eq.' + b.workspace + '&owner_id=eq.' + user.id +
        '&memberships.user_id=eq.' + user.id + '&memberships.role=eq.owner',{headers});
      if (!ownership.ok || (await ownership.json())[0]?.id !== b.workspace) return respond(403);

      const raw = decode(keyMaterial);
      if (raw.length !== 32) return respond(503);
      const key = await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
      const aad = (purpose:string) => encode(JSON.stringify([kind+'-v1',client_id,redirect_uri,user.id,claims.session_id,b.workspace,purpose]));
      async function seal(purpose:string,data:object) {
        const iv = random(12);
        const cipher = await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(purpose)},key,encode(JSON.stringify(data)));
        return base(iv) + '.' + base(new Uint8Array(cipher));
      }
      async function open(purpose:string,value:string) {
        const parts = value.split('.');
        if (parts.length !== 2) throw Error();
        const plain = await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(parts[0]),additionalData:aad(purpose)},key,decode(parts[1]));
        const data = JSON.parse(new TextDecoder().decode(plain));
        if (!(data.until > Date.now())) throw Error();
        return data;
      }
      const form = (values:Record<string,string>) => ({method:'POST',body:new URLSearchParams(values)});
      const revoke = (token:string) => call('https://oauth2.googleapis.com/revoke',form({token}));
      if (action === 'begin') {
        const state = base(random(32)), verifier = base(random(48));
        const challenge = base(new Uint8Array(await crypto.subtle.digest('SHA-256',encode(verifier))));
        const params = new URLSearchParams({client_id,redirect_uri,scope,state,response_type:'code',
          access_type:'online',prompt:'consent select_account',code_challenge_method:'S256',code_challenge:challenge});
        return respond(200,{url:'https://accounts.google.com/o/oauth2/v2/auth?' + params,
          proof:await seal('flow',{state,verifier,until:Date.now()+300000})});
      }
      const read = async (token:string,path:string) => {
        const result = await call((calendar ? calendarAPI : gmail)+path,{method:'GET',headers:{Authorization:'Bearer '+token}});
        if (!result.ok) throw Error();
        return result.json();
      };
      if (action === 'finish') {
        const flow = await open('flow',b.proof);
        if (flow.state !== b.state || b.code.length > 2048) return respond(400);
        const token = await call('https://oauth2.googleapis.com/token',form({client_id,client_secret,
          code:b.code,code_verifier:flow.verifier,grant_type:'authorization_code',redirect_uri}));
        if (!token.ok) return respond(401);
        const grant = await token.json();
        const access = grant.access_token;
        if (!access) return respond(401);
        try {
          if (typeof grant.scope !== 'string' || grant.scope.split(' ').sort().join(' ') !== scope.split(' ').sort().join(' ') || grant.refresh_token || grant.token_type !== 'Bearer' ||
              !Number.isInteger(grant.expires_in) || grant.expires_in < 60) throw Error();
          const until = Date.now()+Math.min(grant.expires_in-30,900)*1000;
          const id = crypto.randomUUID();
          const handle = await seal('access',{access,until,id});
          if (calendar) {
            const params = new URLSearchParams({minAccessRole:'owner',maxResults:'50',
              fields:'nextPageToken,items(id,summary,primary,accessRole)'});
            const list = await read(access,'users/me/calendarList?'+params);
            const owned = (list.items ?? []).slice(0,50).filter((c:CalendarItem) =>
              c.accessRole === 'owner' && typeof c.id === 'string' && c.id.length < 512 && c.id.includes('@'));
            const primary = owned.find((c:CalendarItem) => c.primary);
            if (primary?.id.toLowerCase() !== user.email.toLowerCase()) throw Error();
            const calendars = await Promise.all(owned.map(async (c:CalendarItem) => ({
              name:clean(c.summary,100) || 'Unnamed calendar',
              selection:await seal(id,{id:c.id,until}),
            })));
            return respond(200,{until,handle,calendars,limited:!!list.nextPageToken});
          }
          const profile = await read(access,'profile?fields=emailAddress');
          if (profile.emailAddress.toLowerCase() !== user.email.toLowerCase()) throw Error();
          return respond(200,{until,handle});
        } catch {
          await revoke(access).catch(()=>undefined);
          return respond(403);
        }
      }
      const session = await open('access',b.handle);
      if (action === 'disconnect') return respond((await revoke(session.access)).ok ? 200 : 502);
      if (calendar) {
        const selected = await open(session.id,b.selection);
        const start = Date.parse(b.start), end = Date.parse(b.end);
        if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || end-start > 26*3600000 ||
            Math.abs(start-Date.now()) > 91*86400000) return respond(400);
        const params = new URLSearchParams({timeMin:new Date(start).toISOString(), timeMax:new Date(end).toISOString(),
          singleEvents:'true',orderBy:'startTime',maxResults:'25',timeZone:'UTC',showDeleted:'false',
          fields:'nextPageToken,items(summary,start(date,dateTime),end(date,dateTime))'});
        const list = await read(session.access,'calendars/'+encodeURIComponent(selected.id)+'/events?'+params);
        const events = (list.items ?? []).slice(0,25).flatMap((event:GoogleEvent) => {
          const title = clean(event.summary,140) || 'Busy';
          const from = event.start?.date, to = event.end?.date;
          if (from && to && day(from) && day(to) && from < to)
            return [{title,start:from,end:to,allDay:true}];
          const a = Date.parse(event.start?.dateTime ?? ''), z = Date.parse(event.end?.dateTime ?? '');
          if (!Number.isFinite(a) || !Number.isFinite(z) || z<a || a>=end || z<=start) return [];
          return [{title,start:new Date(a).toISOString(),end:new Date(z).toISOString(),allDay:false}];
        });
        return respond(200,{events,limited:!!list.nextPageToken});
      }
      if (action === 'search') {
        const q = b.query.trim();
        if (!q || q.length>120 || clean(q,120)!==q) return respond(400);
        const params = new URLSearchParams({q,maxResults:'5',fields:'messages(id)'});
        const list = await read(session.access,'messages?' + params);
        const results = await Promise.all((list.messages ?? []).slice(0,5).map(async ({id}:{id:string}) => {
          if (!/^[a-zA-Z0-9_-]{1,100}$/.test(id)) throw Error();
          const meta = await read(session.access,'messages/'+id+'?format=metadata&metadataHeaders=Subject&metadataHeaders=From&fields=payload(headers)');
          const header = (name:string) => clean(meta.payload?.headers?.find((h:{name:string})=>h.name.toLowerCase()===name)?.value,140);
          return {subject:header('subject'),from:header('from'),
            selection:await seal(session.id,{id,until:Math.min(session.until,Date.now()+120000)})};
        }));
        return respond(200,{results});
      }
      const selected = await open(session.id,b.selection);
      const message = await read(session.access,'messages/'+selected.id+'?format=full&fields=snippet');
      return respond(200,{snippet:clean(message.snippet,400)});
    } catch { return respond(400); }
  };
}

type CalendarItem = {id:string;summary?:string;primary?:boolean;accessRole:string};
type EventTime = {date?:string;dateTime?:string};
type GoogleEvent = {summary?:string;start?:EventTime;end?:EventTime};
const day = (value:string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0,10) === value;
