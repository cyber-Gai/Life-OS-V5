import type { KV } from './kv';
import type { Entity } from './types';

export type MutationKind = 'create' | 'update' | 'delete';
export type MutationStatus = 'pending' | 'conflict' | 'rejected';
export type ServerState = { version: number; deleted: boolean; title?: string; fields?: Record<string, unknown> };
export type Lock = <T>(fn: () => Promise<T>) => Promise<T>;

export interface Mutation {
  key: string;            // storage key (random); ORDER comes from seq, not from the key
  seq?: number;           // per-account sequence, allocated under a cross-tab lock. Absent on records written before this field existed.
  opId: string;           // idempotency key sent to the server
  userId: string;         // the account that made the change; never sent under another session
  entity: Entity;
  kind: MutationKind;
  entityId: string;
  workspaceId: string;
  baseVersion: number | null;
  payload: Record<string, unknown>;
  status: MutationStatus;
  attempts: number;
  serverState?: ServerState;
  error?: string;
  createdAt: number;
}
export type Draft = Pick<Mutation, 'entity' | 'kind' | 'entityId' | 'workspaceId' | 'baseVersion' | 'payload'>;

function localLock(): Lock {
  let tail: Promise<unknown> = Promise.resolve();
  return fn => { const run = tail.then(fn, fn); tail = run.catch(() => {}); return run; };
}

/**
 * One storage record per mutation. Dependent records (goal -> project -> task) must reach the server parent-first,
 * so the order is a sequence number allocated while holding a lock shared by every tab of this account.
 * Ordering by timestamp or by random key is not safe: two tabs can write in the same millisecond, and the server
 * would then reject a child before its parent exists.
 */
export class Outbox {
  constructor(
    private kv: KV,
    readonly userId: string,
    private newId: () => string = () => crypto.randomUUID(),
    private now: () => number = Date.now,
    private lock: Lock = localLock(),
  ) {}

  async enqueue(d: Draft): Promise<Mutation> {
    return this.lock(async () => {
      const existing = await this.list();
      const seq = existing.reduce((max, m) => Math.max(max, m.seq ?? 0), 0) + 1;
      const m: Mutation = {
        ...d, key: `m:${this.newId()}`, seq, opId: this.newId(), userId: this.userId,
        status: 'pending', attempts: 0, createdAt: this.now(),
      };
      await this.kv.set(m.key, m);
      return m;
    });
  }

  /** Oldest first. Records without a sequence (written by earlier versions) come before every new record. */
  async list(): Promise<Mutation[]> {
    const all = (await this.kv.entries<Mutation>('m:')).map(([, v]) => v);
    return all.sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0) || a.createdAt - b.createdAt);
  }
  freshOpId() { return this.newId(); }
  put(m: Mutation) { return this.kv.set(m.key, m); }
  remove(key: string) { return this.kv.del(key); }
}
