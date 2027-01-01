import {it,expect,vi} from 'vitest';
import {counts,snapshots,followUp,markSnapshot,recent} from '../../src/lib/across';
import {emptyData,type Data} from '../../src/lib/types';
import type {KV} from '../../src/lib/kv';

const day='2027-01-04', now=2000000;
const owner=['a','b','c'].map(id=>({id,name:id,kind:'personal'}));
const b={workspace_id:'b',due:day};
const data={...emptyData(),tasks:[b,{...b,due:'2027-01-03'},{...b,done:true},{...b,workspace_id:'a'}],
 goals:['active','paused'].map(status=>({...b,status,target_date:day})),milestones:[b,{...b,done:true}],
 events:[{...b,starts_at:'2027-01-03T23:55:00Z',ends_at:'2027-01-04T00:05:00Z',timezone:'Africa/Accra'}]} as unknown as Data;
function fixture(){
 const store=new Map<string,unknown>();
 for(const [key,value] of Object.entries(data))store.set('data:b:'+key,value);

 const get=vi.fn(async(key:string)=>store.get(key));
 const kv={get} as unknown as KV;
 markSnapshot(kv,'b',now-900000);
 return {kv,get,store,read:(id='a',spaces=owner)=>snapshots(kv,spaces,id,emptyData(),day,now)};
}
it('filters mixed rows, Ghana midnight, finished items and inactive goals',()=>{
 expect(counts(data,'b',day)).toEqual({due:1,late:1,goals:1,milestones:1,events:1});
});
it('keeps stale, missing, and unsupported calendar states distinct',async()=>{
 const {store,read,get}=fixture();
 store.delete('data:b:events');
 const rows=await read();
 expect(rows[0]).toMatchObject({age:15,counts:{events:null,due:1}});
 expect(rows[1].counts).toBeUndefined();
 expect(get.mock.calls.every(([k])=>/^(gai:context:excluded|data:[abc]:(snapshotAt|tasks|projects|events|milestones|goals))$/.test(k))).toBe(true);
});
it('denies unowned and excluded sources before reads and caps comparisons',async()=>{
 const {read,get,store}=fixture();
 expect(await read('foreign')).toEqual([]);
 expect(get).not.toHaveBeenCalled();
 store.set('gai:context:excluded',['b']);
 expect(await read('b')).toEqual([]);
 expect(await read()).toHaveLength(2);
 expect(get.mock.calls.some(([k])=>k.startsWith('data:b:'))).toBe(false);
 expect(await read('a',[...owner,...Array.from({length:20},(_,i)=>({...owner[0],id:String(i)}))])).toHaveLength(12);
});
it('recognizes bounded follow-ups without swallowing named tasks',()=>{
 expect(followUp('What about the others?')).toBe('across');
 expect(followUp('What did I ask?')).toBe('recap');
 expect(followUp("What's next?")).toBe('focus');
 expect(followUp('Did it sync?')).toBe('status');
 expect(followUp('Mark them done')).toBe('clarify');
 expect(followUp('Mark Pack done')).toBeUndefined();
});

it('expires context after 15 minutes, cache replacement or a new session',()=>{
 const {kv}=fixture();
 expect(recent(kv,'b',now)).toBe(false);
 markSnapshot(kv,'b',now);
 expect(recent(kv,'b',now)).toBe(true);
 expect(recent({...kv},'b',now)).toBe(false);
 expect(recent(kv,'a',now)).toBe(false);
 markSnapshot(kv,'b');
 expect(recent(kv,'b',now)).toBe(false);
});
