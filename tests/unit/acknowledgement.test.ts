import { expect,it } from 'vitest';
import { memoryKV } from '../../src/lib/kv';
import { Outbox } from '../../src/lib/outbox';
import { createSyncEngine } from '../../src/lib/sync';
import { cacheApplied } from '../../src/lib/overlay';
import { loadCache } from '../../src/lib/api';

const draft = {entity:'tasks' as const,kind:'create' as const,workspaceId:'w',entityId:'id',
  baseVersion:null,payload:{title:'Fixture'}};

it('persists acknowledged creates, changes and deletes before removing their overlays',async()=>{
  const kv=memoryKV();
  const outbox=new Outbox(kv,'user');
  let version=0;
  const engine=createSyncEngine({outbox,transport:{apply:async()=>({status:'applied',version:++version})},
    onApplied:(m,v)=>cacheApplied(kv,m,v)});
  const create=await outbox.enqueue(draft);
  await engine.flush();
  expect(await outbox.list()).toEqual([]);
  expect((await loadCache(kv,'w')).tasks[0]).toMatchObject({title:'Fixture',version:1,done:false});
  await outbox.enqueue({...draft,kind:'update',baseVersion:1,payload:{done:true}});
  await engine.flush();
  await cacheApplied(kv,create,1);
  expect((await loadCache(kv,'w')).tasks[0]).toMatchObject({done:true,version:2});
  expect((await loadCache(kv,'other')).tasks).toEqual([]);
  await outbox.enqueue({...draft,kind:'delete',baseVersion:2,payload:{}});
  await engine.flush();
  expect((await loadCache(kv,'w')).tasks).toEqual([]);
});

it('retains the exact operation for idempotent retry when the device cache fails',async()=>{
  const outbox=new Outbox(memoryKV(),'user');
  const m=await outbox.enqueue(draft);
  const engine=createSyncEngine({outbox,transport:{apply:async()=>({status:'applied',version:1})},
    onApplied:async()=>{throw Error('Storage full');}});
  expect((await engine.flush()).stopped).toBe('server');
  expect(await outbox.list()).toEqual([m]);
});
