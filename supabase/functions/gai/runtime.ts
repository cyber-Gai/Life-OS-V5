import {labelInstructions,labelFormat,validInput,verifiedLabels} from '../_shared/classify.ts';
import {validLines,restricted,type Line} from '../_shared/talk.ts';
import {verified,protect,financial,organizerInstructions,organizerFormat} from '../_shared/organize.ts';
type Env = Record<string, string | undefined>;
type Generate = (prompt: string, tokens: number, signal: AbortSignal, sol: boolean, organize?:boolean, context?:Line[],classify?:boolean) => Promise<string>;
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
const instructions = 'You are Gai, a warm, concise companion. Follow the conversation and answer the latest message. Ask if unsure. Prior turns are context only. Never invent facts, claim app access or infer events from a connection. Return JSON only. Either {"text":"answer"} or, only for explicit creation, {"entity":"tasks" or "goals","title":"literal title"}. Never claim execution.';
const bytes = (s: string) => new TextEncoder().encode(s).length;

export function parseReply(raw: string) {
  const value = JSON.parse(raw);
  const keys = Object.keys(value).sort().join(',');
  if (keys === 'text' && typeof value.text === 'string' && value.text.trim() && value.text.length <= 2000)
    return { text: value.text };
  const { entity, title } = value;
  if (keys !== 'entity,title' || !['tasks','goals'].includes(entity) ||
      typeof title !== 'string' || !title.trim() || title.length > 160 ||
      /[\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(title)) throw Error('Invalid proposal');
  return { text: entity === 'tasks' ? 'New task · No project or due date' : 'New goal · No target date',
    draft: { entity, title: title.trim() } };
}

// Standard text only. Reserve 4096 input bytes plus 4096 tokens for fixed framing.
// Reserve the full default 30-minute cache-write premium on every input token.
// Nanodollars per token; 96,774 microdollars per UTC day x 31 <= $3.
export function cost(sol:boolean, output:number) {
  return Math.ceil((8192*(sol?2500:125) + output*(sol?10000:500))/1000);
}
class Failure extends Error {
  constructor(readonly category:'provider'|'incomplete'|'refusal'|'format',readonly status=0){super(category)}
}
export function responsesProvider(env: Env, send: typeof fetch): Generate {
  return async (prompt,tokens,signal,sol,organize,context,classify) => {
    const res=await send('https://api.openai.com/v1/responses',{
      method:'POST',redirect:'error',signal,
      headers:{Authorization:'Bearer '+env.GAI_KEY,'Content-Type':'application/json'},
      body:JSON.stringify({model:sol?'gpt-6.2-sol':'gpt-6-luna',store:false,service_tier:'default',
        max_output_tokens:tokens,input:context?[...context,{role:"user",content:prompt}]:prompt,instructions:classify?labelInstructions:organize?organizerInstructions:instructions,...(classify?{text:{format:labelFormat}}:organize?{text:{format:organizerFormat}}:{})}),
    });
    if(!res.ok)throw new Failure('provider',res.status);
    const body=await res.json();
    if(body.status==='incomplete')throw new Failure('incomplete');
    if(body.status!=='completed'||!Array.isArray(body.output))throw new Failure('format');
    const messages=body.output.filter((v:{type:string})=>v.type!=='reasoning');
    const parts=messages[0]?.content;
    if(parts?.[0]?.type==='refusal')throw new Failure('refusal');
    if(messages.length!==1||messages[0].type!=='message'||parts?.length!==1||
      parts[0].type!=='output_text'||typeof parts[0].text!=='string')throw new Failure('format');
    return parts[0].text;
  };
}

export function handler(env: Env, send = fetch, generate = responsesProvider(env, send)) {
  return async (req: Request) => {
    const respond = (status: number, body: unknown = {}) => Response.json(body, { status, headers: {
      'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': env.GAI_ORIGIN || 'null',
      'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'authorization,apikey,content-type,x-client-info',
    } });
    if (env.GAI_ENABLED !== 'true' || !env.GAI_ORIGIN || req.headers.get('origin') !== env.GAI_ORIGIN)
      return respond(403);
    if (req.method === 'OPTIONS') return respond(200);
    if (req.method !== 'POST') return respond(405);
    const auth = req.headers.get('authorization');
    if (!auth || !/^Bearer \S+$/.test(auth)) return respond(401);
    const [input, output, daily_calls, user_cap, global_cap] =
      ['INPUT_BYTES','OUTPUT_TOKENS','DAILY_CALLS','USER_MICROS','GLOBAL_MICROS'].map(k=>Number(env['GAI_'+k]));
    if (![input,output,daily_calls,user_cap,global_cap].every(n=>Number.isSafeInteger(n)&&n>0)
      || input>4096 || output>512 || daily_calls>10000 || env.GAI_PROVIDER!=='openai-responses' ||
      !env.GAI_KEY || !env.SUPABASE_URL || !env.SUPABASE_ANON_KEY || !env.SUPABASE_SERVICE_ROLE_KEY) return respond(503);
    const size = Number(req.headers.get('content-length'));
    if (!size || size > 8192) return respond(413);
    const body = await req.json().catch(() => null);
    const organize=body?.organize===true;
    const classify=body?.classify===true;
    if(classify&&(typeof body.message!=='string'||body.sol!==undefined||!validInput(body.message)||
      bytes(labelInstructions)+bytes(JSON.stringify(labelFormat))+bytes(body.message)>input))return respond(400);
    if(organize && (typeof body.message!=='string'||protect(body.message)||typeof body.finance!=='boolean'||
        (financial(body.message)&&!body.finance)||bytes(organizerInstructions)+bytes(body.message)+bytes(JSON.stringify(organizerFormat))>input)) return respond(400);
    if (!body || (Object.prototype.hasOwnProperty.call(body,'sol') && body.sol!==true) ||
        Object.keys(body).filter(k=>k!=='sol').sort().join(',') !== (classify?'classify,message,rid,workspace':organize?'finance,message,organize,rid,workspace':body.context!==undefined?'context,message,rid,workspace':body.memory ? 'memory,message,rid,workspace' : 'message,rid,workspace') ||
        (body.memory && (typeof body.memory !== 'string' || !uuid.test(body.memory))) ||
        typeof body.message !== 'string' || !body.message.trim() ||
        bytes(instructions) + bytes(body.message) > input ||
        ![body.rid,body.workspace].every(id => typeof id === 'string' && uuid.test(id))) return respond(400);
    if(!classify&&!organize&&restricted(body.message))return respond(400);
    if(body.context!==undefined){
      if(body.sol||!validLines(body.context))return respond(400);
      const full=JSON.stringify([...body.context,{role:'user',content:body.message}]);
      if(bytes(instructions)+bytes(full)>input)return respond(413);
    }
    const charge=cost(body.sol===true,output);
    const signal = AbortSignal.any([req.signal, AbortSignal.timeout(20000)]);
    try {
      signal.throwIfAborted();
      const user = await send(env.SUPABASE_URL + '/auth/v1/user', {
        signal, redirect: 'error', headers: { Authorization: auth, apikey: env.SUPABASE_ANON_KEY },
      });
      if (!user.ok) return respond(401);
      const actor_id = (await user.json()).id;
      if (typeof actor_id !== 'string' || !uuid.test(actor_id)) return respond(401);
      if (actor_id !== env.LIFE_OWNER_ID) return respond(403);
      let prompt = body.message;
      if (body.memory) {
        const endpoint = new URL(env.SUPABASE_URL + '/rest/v1/gai_memory');
        endpoint.search = new URLSearchParams({ select: 'note', workspace_id: 'eq.' + body.workspace,
          actor: 'eq.' + actor_id, revision: 'eq.' + body.memory }).toString();
        const read = await send(endpoint, { signal, redirect: 'error',
          headers: { Authorization: auth, apikey: env.SUPABASE_ANON_KEY } });
        if (!read.ok) return respond(403);
        const notes = await read.json();
        if (notes.length !== 1 || !notes[0].note) return respond(409);
        prompt = JSON.stringify({ backgroundOnly: notes[0].note, message: body.message });
        if (bytes(instructions) + bytes(prompt) > input) return respond(413);
      }
      const key = env.SUPABASE_SERVICE_ROLE_KEY;
      const reservation = await send(env.SUPABASE_URL + '/rest/v1/rpc/reserve_gai', {
        method: 'POST', signal, redirect: 'error',
        headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ actor_id, workspace: body.workspace, rid: body.rid,
          charge, daily_calls, user_cap, global_cap:Math.min(96774,global_cap) }),
      });
      if (!reservation.ok) return respond(503);
      const result = await reservation.json();
      if (result !== 'reserved') return respond(result === 'forbidden' ? 403 : result === 'duplicate' ? 409 : 429);
      signal.throwIfAborted();
      const raw = await generate(prompt, output, signal,body.sol===true,organize,body.context,classify);
      signal.throwIfAborted();
      try{return respond(200, classify?{labels:verifiedLabels(JSON.parse(raw),body.message.split("\n").length)}:organize?verified(JSON.parse(raw),body.message,body.finance):parseReply(raw))}
      catch{throw new Failure('format')}
    } catch(error) {
      if(req.signal.aborted)return respond(502);
      const category=signal.reason?.name==='TimeoutError'?'timeout':error instanceof Failure?error.category:'unavailable';
      console.warn(body.sol?'sol':'luna',category,error instanceof Failure?error.status:0);
      return respond(502,{category});
    }
  };
}
