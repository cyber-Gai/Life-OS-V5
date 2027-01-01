import {it,expect} from 'vitest';
import {preferredSpace,suggestedSpace} from '../../src/lib/ownerTalk';
const owned=[{id:'a',name:'Study',kind:'academic'},{id:'p',name:'Personal',kind:'personal'}];
it('uses a valid previous choice, then Personal, even when returned last',()=>{
 expect(preferredSpace(owned,'a')).toBe('a');
 expect(preferredSpace(owned,'gone')).toBe('p');
 expect(preferredSpace(owned)).toBe('p');
 expect(preferredSpace([])).toBe('');
});
it('does not guess mixed destinations or suggest unavailable spaces',()=>{
 expect(suggestedSpace('Laundry',owned)?.id).toBe('p');
 expect(suggestedSpace('Exam and laundry',owned)).toBeUndefined();
 expect(suggestedSpace('Office paperwork',owned)).toBeUndefined();
});
