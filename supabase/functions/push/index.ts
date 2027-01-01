import {createClient} from 'npm:@supabase/supabase-js@2.49.8';
import {allowed,alarm,deliver,authorizedTick} from './policy.ts';
const env=(name:string)=>Deno.env.get(name)||'';
const origin='https://cyber-gai.github.io';
const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization,apikey,content-type,x-client-info','Cache-Control':'no-store'};
Deno.serve(async req=>{
 const reply=(status:number)=>new Response('{}',{status,headers});
 try{
  const owner=env('LIFE_OWNER_ID');
  if(!owner)return reply(403);
  const worker=env('PUSH_CRON_TOKEN');
  const cron=await authorizedTick(req.headers.get('x-worker'),worker);
  if(!cron&&req.headers.get('origin')!==origin)return reply(403);
  if(req.method==='OPTIONS'){
   if(env('PUSH_ENABLED')==='false'){
    const jwk=JSON.parse(env('PUSH_PRIVATE_JWK'));
    const point=Uint8Array.from(atob('BMwrp9kZBBeY6rX5ZQYPeBBfEwbfMHwB0k3j6niC0XQbKplnxN7PYcqzlIPA3lS6bpvVXQV75StWBLYL_XPhXGI'.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
    const alg={name:'ECDSA',namedCurve:'P-256'};
    const sign=await crypto.subtle.importKey('jwk',jwk,alg,false,['sign']);
    const verify=await crypto.subtle.importKey('raw',point,alg,false,['verify']);
    const params={name:'ECDSA',hash:'SHA-256'};
    const challenge=crypto.getRandomValues(new Uint8Array(32));
    const ok=await crypto.subtle.verify(params,verify,await crypto.subtle.sign(params,sign,challenge),challenge);
    return reply(ok&&worker.length>=40&&env('PUSH_CONTACT').startsWith('mailto:')?200:403);
   }
   return reply(env('PUSH_ENABLED')==='true'?201:403);
  }
  if(env('PUSH_ENABLED')!=='true')return reply(403);
  if(req.method!=='POST')return reply(405);
  const db=createClient(env('SUPABASE_URL'),env('SUPABASE_SERVICE_ROLE_KEY'),{auth:{persistSession:false}});
  if(cron){
   const key=JSON.parse(env('PUSH_PRIVATE_JWK'));
   const {data,error}=await db.rpc('claim_push',{p_owner:owner});
   if(error)return reply(503);
   for(const row of data){
    try{
     const {data:active}=await db.from('push_device').select('endpoint').eq('owner_id',owner).single();
     if(active?.endpoint===row.destination&&!await deliver(row.destination,key,env('PUSH_CONTACT')))console.warn('push_rejected');
    }catch{console.warn('push_failed')}
   }
   return reply(200);
  }
  const token=req.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
  if(!token||(await db.auth.getUser(token)).data.user?.id!==owner)return reply(403);
  const {action,endpoint,when}=await req.json();
  async function status(slot:string){
   const {data,error}=await db.from('push_alarm').select('due,claimed').eq('owner_id',owner).eq('slot',slot).maybeSingle();
   if(error)return reply(503);
   const state=!data?'unused':data.claimed?'processed':Date.parse(data.due)<Date.now()-300000?'expired':'pending';
   return new Response(JSON.stringify({state}),{headers:{...headers,'Content-Type':'application/json'}});
  }
  if(action==='ready')return status('test');
  if(!allowed(endpoint))return reply(400);
  if(action==='enable'){
   const {error}=await db.from('push_device').upsert({owner_id:owner,endpoint},{ignoreDuplicates:true});
   if(error)return reply(409);
  }
  const device=()=>db.from('push_device');
  if(action==='disable'){
   const {error}=await device().delete().eq('owner_id',owner).eq('endpoint',endpoint);
   return reply(error?503:200);
  }
  const {data}=await device().select('endpoint').eq('owner_id',owner).single();
  if(data?.endpoint!==endpoint)return reply(409);
  if(action==='enable'||action==='status')return reply(200);
  const slot=alarm(when,Date.now());
  if(action!=='confirm'||!slot)return reply(400);
  const {error}=await db.from('push_alarm').insert({owner_id:owner,endpoint,...slot});
  if(error?.code==='23505')return status(slot.slot);
  return reply(error?503:200);
 }catch{return reply(400)}
});
