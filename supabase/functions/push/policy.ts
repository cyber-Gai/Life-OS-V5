export function allowed(endpoint:unknown):endpoint is string{
 return typeof endpoint==='string'&&/^https:\/\/web\.push\.apple\.com\/[a-zA-Z0-9_-]{32,900}$/.test(endpoint);
}
export function alarm(value:unknown,now:number){
 if(value==='test')return {slot:'test',due:new Date(now).toISOString()};
 if(typeof value!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value))return;
 const due=value+':00.000Z',t=Date.parse(due);
 if(t>now&&t<=now+90*86400000&&new Date(t).toISOString()===due)return {slot:value,due};
}
const encode=(bytes:Uint8Array)=>btoa(String.fromCharCode(...bytes)).split('+').join('-').split('/').join('_').replace(/=+$/,'');
export async function deliver(endpoint:string,key:JsonWebKey,contact:string,send=fetch){
 if(!allowed(endpoint)||!key.x||!key.y||!contact.startsWith('mailto:'))throw Error();
 const bytes=new TextEncoder();
 const part=(v:object)=>encode(bytes.encode(JSON.stringify(v)));
 const data=part({typ:'JWT',alg:'ES256'})+'.'+part({aud:'https://web.push.apple.com',exp:Math.floor(Date.now()/1000)+3600,sub:contact});
 const privateKey=await crypto.subtle.importKey('jwk',key,{name:'ECDSA',namedCurve:'P-256'},false,['sign']);
 const sig=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},privateKey,bytes.encode(data));
 const raw=(s:string)=>Uint8Array.from(atob(s.split('-').join('+').split('_').join('/')),c=>c.charCodeAt(0));
 const pub=encode(new Uint8Array([4,...raw(key.x),...raw(key.y)]));
 return (await send(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(5000),
  headers:{TTL:'120',Authorization:'vapid t='+data+'.'+encode(new Uint8Array(sig))+', k='+pub},body:new Uint8Array()})).ok;
}
export async function authorizedTick(header:string|null,worker:string,now=Date.now()){
 if(worker.length<40||!header||!/^\d{10}\.[0-9a-f]{64}$/.test(header))return false;
 const [seconds,hex]=header.split('.');
 if(Math.abs(now/1000-Number(seconds))>45)return false;
 const utf=new TextEncoder();
 const key=await crypto.subtle.importKey('raw',utf.encode(worker),{name:'HMAC',hash:'SHA-256'},false,['verify']);
 return crypto.subtle.verify('HMAC',key,Uint8Array.from(hex.match(/../g)!,b=>parseInt(b,16)),utf.encode('lifeos-push:'+seconds));
}
