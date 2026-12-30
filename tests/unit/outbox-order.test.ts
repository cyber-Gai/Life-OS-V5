// Regression (review finding 3): dependent offline mutations must be applied parent-first, even across tabs.
import { describe, expect, it } from 'vitest';
import { memoryKV } from '../../src/lib/kv';
import { Outbox } from '../../src/lib/outbox';
import { createSyncEngine, localMutex } from '../../src/lib/sync';
import { FakeServer } from './helpers';

const sameMs = () => 1_000;
// Ids chosen so that a naive "sort by random key" would put tab B's record first.
const tabAId = () => 'ffffffff-0000-4000-8000-000000000001';
const tabBId = () => '00000000-0000-4000-8000-000000000002';
const parent = { entity: 'goals' as const, kind: 'create' as const, entityId: 'goal-1', workspaceId: 'ws', baseVersion: null, payload: { title: 'Goal' } };
const child = { entity: 'projects' as const, kind: 'create' as const, entityId: 'proj-1', workspaceId: 'ws', baseVersion: null, payload: { title: 'Project', goal_id: 'goal-1' } };

describe('outbox ordering across tabs', () => {
  it('a child written by tab B after its parent in tab A stays after it, in the same millisecond', async () => {
    const kv = memoryKV(), lock = localMutex();
    const tabA = new Outbox(kv, 'user-a', tabAId, sameMs, lock);
    const tabB = new Outbox(kv, 'user-a', tabBId, sameMs, lock);
    await tabA.enqueue(parent);
    await tabB.enqueue(child);
    expect((await tabA.list()).map(m => m.entityId)).toEqual(['goal-1', 'proj-1']);
  });

  it('a flush started from tab B sends the parent before the child', async () => {
    const kv = memoryKV(), lock = localMutex(), server = new FakeServer(), sent: string[] = [];
    const original = server.apply.bind(server);
    server.apply = async m => { sent.push(m.entityId); return original(m); };
    const tabA = new Outbox(kv, 'user-a', tabAId, sameMs, lock);
    const tabB = new Outbox(kv, 'user-a', tabBId, sameMs, lock);
    await tabA.enqueue(parent);
    await tabB.enqueue(child);
    await createSyncEngine({ outbox: tabB, transport: server, runExclusive: lock }).flush();
    expect(sent).toEqual(['goal-1', 'proj-1']);
  });

  it('concurrent writes from both tabs get distinct, gap-free sequence numbers', async () => {
    const kv = memoryKV(), lock = localMutex();
    const tabA = new Outbox(kv, 'user-a', undefined, sameMs, lock);
    const tabB = new Outbox(kv, 'user-a', undefined, sameMs, lock);
    await Promise.all(Array.from({ length: 10 }, (_, i) =>
      (i % 2 ? tabA : tabB).enqueue({ ...parent, entityId: `e${i}` })));
    const seqs = (await tabA.list()).map(m => m.seq);
    expect(seqs).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('records written before the sequence field existed are sent first', async () => {
    const kv = memoryKV();
    await kv.set('m:legacy', { key: 'm:legacy', opId: 'o', userId: 'user-a', entity: 'tasks', kind: 'create', entityId: 'old', workspaceId: 'ws', baseVersion: null, payload: {}, status: 'pending', attempts: 0, createdAt: 5 });
    const outbox = new Outbox(kv, 'user-a', undefined, sameMs);
    await outbox.enqueue({ ...parent, entityId: 'new' });
    expect((await outbox.list()).map(m => m.entityId)).toEqual(['old', 'new']);
  });
});
