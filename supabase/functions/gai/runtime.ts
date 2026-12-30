type Env = Record<string, string | undefined>;
type Generate = (prompt: string, tokens: number, signal: AbortSignal) => Promise<string>;
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
const instructions = 'Return JSON only. Either {"text":"answer"} or, only for explicit creation, {"entity":"tasks" or "goals","title":"literal title"}. Never claim execution.';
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

export function chatProvider(env: Env, send: typeof fetch): Generate {
  return async (prompt, tokens, signal) => {
    const url = new URL(env.GAI_CHAT_URL!);
    if (url.protocol !== 'https:' || url.username || url.password || url.search) throw Error();
    const res = await send(url, {
      method: 'POST', redirect: 'error', signal,
      headers: { Authorization: 'Bearer ' + env.GAI_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: env.GAI_MODEL, max_tokens: tokens, n: 1,
        messages: [{ role: 'system', content: instructions }, { role: 'user', content: prompt }] }),
    });
    if (!res.ok) throw Error();
    const message = (await res.json()).choices[0].message;
    if (message.tool_calls || message.function_call || typeof message.content !== 'string') throw Error();
    return message.content;
  };
}

export function handler(env: Env, send = fetch, generate = chatProvider(env, send)) {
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
    const [input, output, context, inputRate, outputRate, daily_calls, user_cap, global_cap] =
      ['INPUT_BYTES','OUTPUT_TOKENS','CONTEXT_TOKENS','INPUT_NANOS','OUTPUT_NANOS','DAILY_CALLS','USER_MICROS','GLOBAL_MICROS']
        .map(k => Number(env['GAI_' + k]));
    // Reserve the entire pinned model context to include chat framing and tokenizer overhead.
    const nanos = context * inputRate + output * outputRate;
    const charge = Math.ceil(nanos / 1000);
    if (!Number.isSafeInteger(nanos) || context < output ||
      ![input,output,context,inputRate,outputRate,charge,daily_calls,user_cap,global_cap].every(n => Number.isSafeInteger(n) && n > 0)
      || input > 4096 || output > 512 || daily_calls > 10000 ||
      !env.GAI_MODEL || !env.GAI_CHAT_URL || !env.GAI_KEY || !env.SUPABASE_URL ||
      !env.SUPABASE_ANON_KEY || !env.SUPABASE_SERVICE_ROLE_KEY) return respond(503);
    const size = Number(req.headers.get('content-length'));
    if (!size || size > 8192) return respond(413);
    const body = await req.json().catch(() => null);
    if (!body || Object.keys(body).sort().join(',') !== (body.memory ? 'memory,message,rid,workspace' : 'message,rid,workspace') ||
        (body.memory && (typeof body.memory !== 'string' || !uuid.test(body.memory))) ||
        typeof body.message !== 'string' || !body.message.trim() ||
        bytes(instructions) + bytes(body.message) > input ||
        ![body.rid,body.workspace].every(id => typeof id === 'string' && uuid.test(id))) return respond(400);
    const signal = AbortSignal.any([req.signal, AbortSignal.timeout(20000)]);
    try {
      signal.throwIfAborted();
      const user = await send(env.SUPABASE_URL + '/auth/v1/user', {
        signal, redirect: 'error', headers: { Authorization: auth, apikey: env.SUPABASE_ANON_KEY },
      });
      if (!user.ok) return respond(401);
      const actor_id = (await user.json()).id;
      if (typeof actor_id !== 'string' || !uuid.test(actor_id)) return respond(401);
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
          charge, daily_calls, user_cap, global_cap }),
      });
      if (!reservation.ok) return respond(503);
      const result = await reservation.json();
      if (result !== 'reserved') return respond(result === 'forbidden' ? 403 : result === 'duplicate' ? 409 : 429);
      signal.throwIfAborted();
      const raw = await generate(prompt, output, signal);
      signal.throwIfAborted();
      return respond(200, parseReply(raw));
    } catch { return respond(502); }
  };
}
