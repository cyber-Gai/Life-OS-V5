// Calendar's non-eliciting endpoint. No discovery, model, retries or caller-defined tool parameters.
const endpoint='https://calendarmcp.googleapis.com/mcp/v1self';
const versions=['2025-11-25','2025-06-18','2025-03-26'];
type Call=(url:string,init:RequestInit)=>Promise<Response>;
async function resultOf(res:Response,id:number){
 const reader=res.body?.getReader();
 if(!reader)throw Error();
 const stream=res.headers.get('content-type')?.split(';')[0].trim();
 if(stream!=='text/event-stream'&&stream!=='application/json')throw Error();
 const decode=new TextDecoder();
 let length=0,buffer='';
 function unpack(data:string){
   const msg=JSON.parse(data);
   if(msg.jsonrpc!=='2.0'||msg.id!==id||msg.method||msg.error||!msg.result||msg.result.isError)throw Error();
   return msg.result;
 }
 try{
   while(true){
     const {value,done}=await reader.read();
     length+=value?.length??0;
     if(length>524288)throw Error();
     buffer+=decode.decode(value,{stream:!done});
     if(stream==='text/event-stream'){
       const blocks=buffer.split(/\r?\n\r?\n/);
       buffer=blocks.pop()!;
       for(const block of blocks){
         const data=block.split(/\r?\n/).filter(l=>l.startsWith('data:')).map(l=>l.slice(5)).join('\n');
         if(data.trim())return unpack(data);
       }
     }
     if(done){if(stream!=='application/json')throw Error();return unpack(buffer)}
   }
 }finally{await reader.cancel().catch(()=>undefined)}
}
type Stamp={date?:string;dateTime?:string};
type Event={start?:Stamp;end?:Stamp;summary?:string;status?:string};
const date=(s:string)=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const instant=(s?:string)=>s&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(s)?Date.parse(s):NaN;
export class PreviewFailure extends Error {
 constructor(readonly category:'preview_date'|'preview_initialize'|'preview_ack'|'preview_tool'|'preview_format',readonly status?:number){super(category)}
}
export async function primaryDay(call:Call,access:string,day:string){
 let stage:PreviewFailure['category']='preview_date';
 try{
 const start=Date.parse(day);
 if(!date(day)||Math.abs(start-Date.now())>91*86400000)throw Error();
 // Accra is UTC year-round throughout this preview window.
 const end=start+86400000,tomorrow=new Date(end).toISOString().slice(0,10);
 const headers:Record<string,string>={Authorization:'Bearer '+access,Accept:'application/json, text/event-stream','Content-Type':'application/json'};
 async function post(method:string,params:object,id?:number){
   const response=await call(endpoint,{method:'POST',headers:{...headers},body:JSON.stringify({jsonrpc:'2.0',id,method,params})});
   if(!response.ok)throw new PreviewFailure(stage,response.status);
   return response;
 }
 stage='preview_initialize';
 const initial=await post('initialize',{protocolVersion:versions[0],capabilities:{},clientInfo:{name:'Life OS Calendar',version:'1.0.0'}},1);
 const init=await resultOf(initial,1);
 if(!versions.includes(init.protocolVersion)||!init.capabilities?.tools)throw Error();
 headers['MCP-Protocol-Version']=init.protocolVersion;
 const session=initial.headers.get('Mcp-Session-Id');
 if(session)headers['Mcp-Session-Id']=session;
 stage='preview_ack';
 const ack=await post('notifications/initialized',{});
 if(ack.status!==202)throw Error();
 // Omit calendarId. Google defaults to primary. Never list or accept calendars.
 stage='preview_tool';
 const result=await resultOf(await post('tools/call',{name:'list_events',arguments:{
   startTime:day+'T00:00:00',endTime:tomorrow+'T00:00:00',timeZone:'Africa/Accra',
   pageSize:25,orderBy:'startTime',eventType:['DEFAULT','OUT_OF_OFFICE','FOCUS_TIME']
 }},2),2);
 stage='preview_format';
 const page=result.structuredContent??(result.content?.length===1&&result.content[0].type==='text'?JSON.parse(result.content[0].text):null);
 if(!page||!Array.isArray(page.events)||(page.accessRole&&page.accessRole!=='owner'))throw Error();
 const events=page.events.slice(0,25).flatMap((e:Event)=>{
   if(e.status==='cancelled')return [];
   const title=typeof e.summary==='string'?e.summary.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,' ').trim().slice(0,140)||'Busy':'Busy';
   const a=e.start?.date,b=e.end?.date;
   if(a&&b&&date(a)&&date(b)&&a<=day&&day<b)return [{title,start:a,end:b,allDay:true}];
   const x=instant(e.start?.dateTime),z=instant(e.end?.dateTime);
   if(!Number.isFinite(x)||!Number.isFinite(z)||z<=x||x>=end||z<=start)return [];
   return [{title,start:new Date(x).toISOString(),end:new Date(z).toISOString(),allDay:false}];
 });
 return {events,limited:!!page.nextPageToken||page.events.length>25};
 }catch(error){
   throw error instanceof PreviewFailure?error:new PreviewFailure(stage);
 }
}
