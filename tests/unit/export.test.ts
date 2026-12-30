import { describe, expect, it } from 'vitest';
import { buildExport, EXPORT_TABLES, parseExport, serializeExport, summarizeExport } from '../../src/lib/export';

const ws = (id: string, tables: Record<string, any[]> = {}) => ({ workspace: { id, name: `W ${id}`, kind: 'personal' }, tables });
const base = { userId: 'user-1', exportedAt: '2026-12-24T10:00:00.000Z' };

describe('buildExport', () => {
  it('contains exactly the documented top-level fields, with every table present even when empty', () => {
    const f = buildExport({ ...base, workspaces: [ws('w1')] });
    expect(Object.keys(f).sort()).toEqual(['exportedAt', 'format', 'userId', 'version', 'workspaces']);
    expect(Object.keys(f.workspaces[0].tables).sort()).toEqual([...EXPORT_TABLES].sort());
    expect(f.workspaces[0].tables.habits).toEqual([]);
  });
  it('produces identical text for the same data regardless of input order or key order', () => {
    const rowsA = [{ id: 'b', title: 'B', done: false }, { id: 'a', title: 'A', done: true }];
    const rowsB = [{ done: true, title: 'A', id: 'a' }, { title: 'B', id: 'b', done: false }];
    const one = serializeExport(buildExport({ ...base, workspaces: [ws('w2'), ws('w1', { tasks: rowsA })] }));
    const two = serializeExport(buildExport({ ...base, workspaces: [ws('w1', { tasks: rowsB }), ws('w2')] }));
    expect(one).toBe(two);
  });
  it('counts rows per table across workspaces', () => {
    const f = buildExport({ ...base, workspaces: [ws('w1', { tasks: [{ id: '1' }, { id: '2' }], habits: [{ id: 'h' }] }), ws('w2', { tasks: [{ id: '3' }] })] });
    expect(summarizeExport(f)).toMatchObject({ tasks: 3, habits: 1, goals: 0, events: 0 });
  });
});

describe('parseExport', () => {
  const good = serializeExport(buildExport({ ...base, workspaces: [ws('w1', { tasks: [{ id: 't1', title: 'x' }] })] }));
  it('accepts what buildExport wrote (round trip)', () => {
    const r = parseExport(good);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.file.workspaces[0].tables.tasks[0]).toEqual({ id: 't1', title: 'x' });
  });
  it.each([
    ['not json', '{nope', 'not valid JSON'],
    ['null', 'null', 'not an export file'],
    ['wrong format', JSON.stringify({ format: 'other' }), 'not a Life OS export'],
    ['future version', JSON.stringify({ ...JSON.parse(good), version: 99 }), 'unsupported export version 99'],
    ['missing fields', JSON.stringify({ format: 'lifeos-export', version: 1 }), 'missing fields'],
  ])('rejects %s', (_n, text, why) => expect(parseExport(text)).toEqual({ ok: false, error: why }));
  it('rejects a missing table or a row without an id', () => {
    const v = JSON.parse(good); delete v.workspaces[0].tables.events;
    expect(parseExport(JSON.stringify(v))).toEqual({ ok: false, error: 'missing table events' });
    const w = JSON.parse(good); w.workspaces[0].tables.tasks.push({ title: 'no id' });
    expect(parseExport(JSON.stringify(w))).toEqual({ ok: false, error: 'a row in tasks has no id' });
  });
});
