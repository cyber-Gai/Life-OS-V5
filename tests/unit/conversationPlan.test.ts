import {it,expect} from 'vitest';
import {conversationPlan,wantsPlan} from '../../src/lib/conversationPlan';
const sample='Hi Gai. Help me plan my week. Work starts Monday. Visit registration that same morning. Campus activities resume Friday. Official duties begin the following Monday. Bank already sorted. Exercise, drink water and pray daily. Suppose I received GHS500 and spent GHS85. Remind me tomorrow at 5pm to pack. Approval only.';
it('separates scheduling, arithmetic and permission',()=>{
 expect(wantsPlan(sample)).toBe(true);
 expect(wantsPlan('Brain dump: '+sample)).toBe(false);
 const p=conversationPlan(sample,'2027-01-02',[]);
 for(const part of ['4 Jan','8 Jan','11 Jan','overlap','415.00','3 habit'])expect(p.summary).toContain(part);
 expect(p.lines.join(' ')).not.toMatch(/approval|GHS|bank|remind|Hi Gai/i);
 expect(p.reminder).toBe('Remind me tomorrow at 5pm to pack');
});
