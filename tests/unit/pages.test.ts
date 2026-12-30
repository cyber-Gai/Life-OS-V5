import { expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchAll } from '../../src/lib/api';

function fixture(ids:string[], workspace = 'w') {
  return {
    from(table:string) {
      const rows = table === 'tasks' ? ids.map(id => ({id,workspace_id:workspace})) : [];
      return {
        select(){return this;}, eq(){return this;}, is(){return this;}, order(){return this;},
        range(start:number) { return { data:rows.slice(start,start+2), count:rows.length }; },
      };
    },
  } as unknown as SupabaseClient;
}

it('collects every page even when the server caps rows below the requested size', async () => {
  const data = await fetchAll(fixture(['a','b','c','d','e']),'w');
  expect(data.tasks.map(t=>t.id)).toEqual(['a','b','c','d','e']);
});
it('rejects overlapping or foreign pages before cache replacement', async () => {
  await expect(fetchAll(fixture(['a','b','b']),'w')).rejects.toThrow('Inconsistent');
  await expect(fetchAll(fixture(['x'],'other'),'w')).rejects.toThrow('Inconsistent');
});
