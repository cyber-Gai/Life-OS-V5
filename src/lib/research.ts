export type Evidence={url:string;excerpt:string};
const words=(s:string)=>new Set(s.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.filter(w=>w.length>1&&!/^(the|and|or|to|of|in|is|for|what|when|how|does|are|which|did|on|at|can|this)$/.test(w)));
export function compare(question:string,rows:Evidence[]){
 const terms=words(question);
 const seen=new Set<string>();
 const sources=rows.filter(r=>r.url.trim()||r.excerpt.trim()).map(({url,excerpt})=>{
  if(!excerpt.trim()||!/^https:\/\/[a-z0-9.-]+(?:\/[^?#\s\\]*)?$/i.test(url))return;
  let address:URL;
  try{address=new URL(url)}catch{return}
  if(!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(address.hostname)||seen.has(address.href))return;
  seen.add(address.href);
  const best=excerpt.trim().split(/(?<=[.!?])\s+|\n+/).map(line=>{
   const tokens=words(line);
   return {line,hits:[...terms].filter(t=>tokens.has(t))};
  }).sort((a,b)=>b.hits.length-a.hits.length)[0];
  return {address:address.href,host:address.hostname,...best};
 });
 if(!terms.size||!sources.length||sources.some(s=>!s))return;
 const entries=sources.filter(s=>s!==undefined);
 return {entries,missing:[...terms].filter(t=>!entries.some(s=>s.hits.includes(t)))};
}
