type Env = Record<string,string|undefined>;
type Source = { title?:unknown; url?:unknown; description?:unknown };
type Search = (query:string,signal:AbortSignal)=>Promise<Source[]>;
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const clean = (value:unknown,n:number) => typeof value === 'string'
  ? value.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,' ').trim().slice(0,n) : '';

export function brave(key:string,send:typeof fetch):Search {
  return async (q,signal) => {
    const response = await send('https://api.search.brave.com/res/v1/web/search',{
      method:'POST', signal, redirect:'error', cache:'no-store',
      headers:{'Content-Type':'application/json','X-Subscription-Token':key},
      body:JSON.stringify({q,count:5,text_decorations:false,result_filter:['web'],safesearch:'strict'}),
    });
    if (!response.ok) throw Error();
    return (await response.json()).web?.results ?? [];
  };
}

export function sources(items:Source[]) {
  const seen = new Set<string>();
  return items.slice(0,10).flatMap(item=>{
    if (typeof item.url !== 'string' || item.url.length>2048) return [];
    try {
      const url = new URL(item.url);
      if (url.protocol !== 'https:' || url.username || url.password || seen.has(url.href)) return [];
      seen.add(url.href);
      return [{url:url.href,title:clean(item.title,140) || url.hostname,snippet:clean(item.description,320)}];
    } catch {return [];}
  }).slice(0,5);
}

export function searchHandler(env:Env,send=fetch,provider?:Search) {
  return async (req:Request) => {
    const respond = (status:number,body:unknown={})=>Response.json(body,{status,headers:{
      'Cache-Control':'no-store','Access-Control-Allow-Origin':env.SEARCH_ORIGIN || 'null',
      'Access-Control-Allow-Methods':'POST','Access-Control-Allow-Headers':'authorization,apikey,content-type,x-client-info',
    }});
    if (env.SEARCH_ENABLED!=='true' || !env.SEARCH_ORIGIN || req.headers.get('origin')!==env.SEARCH_ORIGIN)
      return respond(403);
    if (req.method==='OPTIONS') return respond(200);
    if (req.method!=='POST') return respond(405);
    const auth=req.headers.get('authorization');
    if (!auth || !/^Bearer \S+$/.test(auth)) return respond(401);
    const db=env.SUPABASE_URL, anon=env.SUPABASE_ANON_KEY, key=env.SUPABASE_SERVICE_ROLE_KEY;
    const [daily_calls,user_cap,global_cap,charge] = [
      env.GAI_DAILY_CALLS,env.GAI_USER_MICROS,env.GAI_GLOBAL_MICROS,env.SEARCH_CALL_MICROS,
    ].map(Number);
    if (!db || !anon || !key || !env.SEARCH_KEY || charge<5000 || daily_calls>10000 ||
        ![daily_calls,user_cap,global_cap,charge].every(n=>Number.isSafeInteger(n)&&n>0)) return respond(503);
    const size=Number(req.headers.get('content-length'));
    if (!(size>0 && size<=2048)) return respond(413);
    const body=await req.json().catch(()=>null);
    if (!body || Object.keys(body).sort().join(',')!=='query,rid,workspace' ||
        ![body.rid,body.workspace].every(id=>typeof id==='string' && uuid.test(id)) ||
        !body.query || clean(body.query,160)!==body.query) return respond(400);
    const signal=AbortSignal.any([req.signal,AbortSignal.timeout(15000)]);
    try {
      signal.throwIfAborted();
      const user=await send(db+'/auth/v1/user',{signal,redirect:'error',headers:{Authorization:auth,apikey:anon}});
      if (!user.ok) return respond(401);
      const actor_id=(await user.json()).id;
      if (typeof actor_id!=='string' || !uuid.test(actor_id)) return respond(401);
      if (actor_id !== env.LIFE_OWNER_ID) return respond(403);
      const reservation=await send(db+'/rest/v1/rpc/reserve_gai',{
        method:'POST',signal,redirect:'error',
        headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},
        body:JSON.stringify({actor_id,workspace:body.workspace,rid:body.rid,charge,daily_calls,user_cap,global_cap:Math.min(96774,global_cap)}),
      });
      if (!reservation.ok) return respond(503);
      const result=await reservation.json();
      if (result!=='reserved') return respond(result==='forbidden'?403:result==='duplicate'?409:429);
      signal.throwIfAborted();
      const items=await (provider ?? brave(env.SEARCH_KEY,send))(body.query,signal);
      signal.throwIfAborted();
      return respond(200,{results:sources(items)});
    } catch { return respond(502); }
  };
}
