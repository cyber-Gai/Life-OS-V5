import {expect,it} from 'vitest';
import {memoryRequest,reviewNote} from '../../src/lib/memoryTalk';
import {preference} from '../../src/lib/planner';
it('keeps the stated activity and proposes only an explicit time preference',()=>{
 const request=memoryRequest('Remember that I study best in mornings')!;
 expect(request).toEqual({kind:'add',note:'I study best in mornings'});
 expect(preference(reviewNote(request,null).add!)).toBe('morning');
 expect(reviewNote(request,'A different note').add).toBeUndefined();
});
it.each(['Remember a private fact','Remember mornings and a private fact','Forget that','Remember not to study in mornings'])('declines ambiguous request %s',s=>{
 expect(memoryRequest(s)).toEqual({kind:'clarify'});
});
it('never deletes mixed content',()=>{
 const req=memoryRequest('Forget that preference')!;
 expect(reviewNote(req,'Prefer afternoons').remove).toBe(true);
 expect(reviewNote(req,'Prefer afternoons. Other text').remove).toBeUndefined();
 expect(reviewNote(memoryRequest('Forget my study preference')!,'I work best in mornings').remove).toBeUndefined();
 expect(reviewNote(req,null).remove).toBeUndefined();
 expect(memoryRequest('What do you remember about me?')).toEqual({kind:'show'});
});
