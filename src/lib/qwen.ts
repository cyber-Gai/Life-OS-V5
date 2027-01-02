import code from '../qwen.worker.txt?raw';
const hash='2655840c7eb90cd8b310a3e3394a91fae30d20012fd8274e9291d688e88325b5';
const runtime='life-q05-runtime';
const url=new URL('./qwen-0289.bin',location.href).href;
const names=[runtime,...['config','model','wasm'].map(n=>'life-q05-webllm/'+n)];
export async function removeModel(){
 for(const n of names)await caches.delete(n);
 if((await caches.keys()).some(n=>names.includes(n)))throw Error();
}
export async function device(){
 const gpu=(navigator as Navigator & {gpu?:{requestAdapter():Promise<{features:Set<string>;info?:{isFallbackAdapter:boolean}}|null>}}).gpu;
 const a=await gpu?.requestAdapter();
 if(!a?.features.has('shader-f16')||a.info?.isFallbackAdapter)return 'Hardware WebGPU with shader-f16 required.';
 const {usage,quota}=await navigator.storage.estimate();
 if(!quota||usage===undefined||quota-usage<950000000)return 'Allow at least 950 MB of available browser storage.';
 await caches.keys();
 return '';
}
export async function launch(install:boolean,signal:AbortSignal,receive:(d:any)=>void){
 const cache=await caches.open(runtime);
 const r=install?await fetch(url,{signal,credentials:'omit',redirect:'error',cache:'no-store'}):await cache.match(url);
 if(!r?.ok)throw Error();
 const bytes=await r.arrayBuffer();
 const digest=await crypto.subtle.digest('SHA-256',bytes);
 if(Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')!==hash)throw Error();
 signal.throwIfAborted();
 if(install)await cache.put(url,new Response(bytes));
 signal.throwIfAborted();
 // A blob worker inherits its creator document's CSP, including on static Pages.
 const frame=document.createElement('iframe');
 frame.hidden=true;
 const channel=new MessageChannel();
 const port=channel.port1;
 port.onmessage=e=>{if(!signal.aborted)receive(e.data)};
 signal.addEventListener('abort',()=>{port.close();frame.remove()},{once:true});
 const sites=install?'https://huggingface.co https://*.huggingface.co https://*.hf.co https://raw.githubusercontent.com':"'none'";
 frame.srcdoc=`<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' blob: 'wasm-unsafe-eval'; worker-src blob:; connect-src ${sites}"><script>
 onmessage=e=>{
 if(e.source!==parent||!e.ports.length)return
 onmessage=null
 const port=e.ports[0]
 try{
 const lib=URL.createObjectURL(new Blob([e.data.bytes],{type:'text/javascript'}))
 const body='import {CreateMLCEngine,prebuiltAppConfig} from '+JSON.stringify(lib)+';'+e.data.code
 const w=new Worker(URL.createObjectURL(new Blob([body],{type:'text/javascript'})),{type:'module'})
 w.onerror=()=>port.postMessage({failed:true})
 w.onmessage=m=>port.postMessage(m.data)
 port.onmessage=m=>w.postMessage(m.data)
 }catch{port.postMessage({failed:true})}
 }
 </script>`;
 frame.onload=()=>frame.contentWindow?.postMessage({bytes,code:'const installing='+install+';'+code},location.origin,[channel.port2]);
 document.body.append(frame);
 return port;
}
