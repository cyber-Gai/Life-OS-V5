import {expect,it} from 'vitest';
import {eligible,excerpts,withExcerpt} from '../../src/lib/excerpt';
import {emptyData,type Data} from '../../src/lib/types';
it('only offers open titles from this workspace and recent user questions',()=>{
 const data={...emptyData(),tasks:[{workspace_id:'w',title:'Read',priority:'High'},{workspace_id:'x',title:'Elsewhere'},{workspace_id:'w',done:true,title:'Finished'}],
 goals:[{workspace_id:'w',status:'active',title:'Learn',description:'Hidden'},{workspace_id:'x',status:'active',title:'Other'}]} as unknown as Data;
 expect(excerpts(data,'w',['Old','Discuss','Discuss','Remember tea'])).toEqual(['Task · Read · High','Goal · Learn','Earlier question · Discuss']);
});
it.each(['Read email','Pay rent','Calendar review','Private memory request','OTP','sk-example','a'.repeat(241)])('excludes %s',s=>expect(eligible(s)).toBe(false));
it('bounds the reviewed payload and omits context by default',()=>{
 expect(withExcerpt('Ask','')).toBe('Ask');
 expect(new TextEncoder().encode(withExcerpt('界'.repeat(200),'界'.repeat(240))).length).toBeLessThan(3000);
});
