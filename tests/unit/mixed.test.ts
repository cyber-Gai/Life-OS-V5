import {it,expect} from 'vitest';
import {mixedPlan,clauses,isMixed} from '../../src/lib/mixed';
import {eligible} from '../../supabase/functions/_shared/classify';
const spaces=['academic','professional','personal'].map(kind=>({kind,id:kind,name:kind}));
const day='2027-01-01';
it('builds a grounded, unselected transition plan in Ghana',()=>{
 const message='Campus tutorials resume Fri Jan 8. Official duties begin Mon 11 January. A new role at work starts Monday Jan 4. I already visited the registry and we agreed on enrollment Monday Jan 4. I explored the banks but payroll account acceptance is uncertain. HR handles supplemental pension forms. I want exercise, drink water and pray on time.';
 expect(isMixed(message)).toBe(true);
 const {items,text}=mixedPlan(clauses(message),day,spaces);
 expect(items.map(i=>[i.kind,i.destination,i.day])).toEqual([
  ['Task','academic','2027-01-08'],['Task','academic','2027-01-11'],
  ['Task','professional','2027-01-04'],['Task','professional','2027-01-04'],
  ['Task','professional',''],['Task','professional',''],
  ...Array(3).fill(['Habit','personal',''])
 ]);
 expect(items[4].title).toMatch(/Confirm/);
 expect(items[5].title).toMatch(/Follow up/);
 expect(items.every(i=>!i.time&&!i.days&&!i.chosen&&!i.link)).toBe(true);
 expect(text).toMatch(/Monday.*4 Jan.*overlap/);
 expect(text).not.toContain('?');
 expect(text).toContain('2 completed');
 expect(items.filter(i=>eligible(i.sourceText!)).map(i=>i.title).join(' ')).not.toMatch(/pension|payroll|pray/i);
});
it('never infers a date from conflicting evidence or destinations from missing ownership',()=>{
 const {items}=mixedPlan(['Classes start Friday Jan 4','A workshop begins tomorrow'],day,[],new Map([[1,'study']]));
 expect(items[0].day).toBe('');
 expect(items.every(i=>!i.destination)).toBe(true);
});
it('anchors spoken relative dates and withholds unresolved ones',()=>{
 for(const message of ['Campus tutorials resume Friday January 8. Official duties begin the following Monday.',
 'Um, campus tutorials resume. That will be a Friday January 8. Official duties will begin on the following Monday.']){
  expect(isMixed(message)).toBe(true);
  expect(mixedPlan(clauses(message),day,spaces).items.map(i=>[i.title,i.day,i.destination])).toEqual([
   ['Resume campus tutorials','2027-01-08','academic'],['Begin official duties','2027-01-11','academic']]);
 }
 expect(mixedPlan(['I visited campus Friday','Official duties begin the following Monday'],day,spaces).items[0]).toMatchObject({kind:'Review',day:''});
});
it('separates past errands, relative actions, owned destinations and exact amounts',()=>{
 const plan=mixedPlan(clauses('I collected the badge and then I need to meet my manager in two days. Submit assignment the following day. Expense GHS 18.05 for notebooks. Income GHS 30 refund.'),day,spaces);
 expect(plan.items.map(i=>[i.title,i.day,i.destination,i.amount])).toEqual([
 ['meet my manager','2027-01-03','professional',''],['Submit assignment','2027-01-04','academic',''],
 ['notebooks','','personal','18.05'],['refund','','personal','30']]);
 expect(plan.items.every(i=>!i.chosen)).toBe(true);
});
it('keeps ambiguous dates and amounts unresolved',()=>{
 for(const line of ['Expense GHS 1.234 coffee','Expense GHS 0 fare','Income GHS 5 or 6','Work begins in 0 days','Classes start February 30','Client meeting tomorrow or Friday','Study the next day']){
  expect(mixedPlan([line],day,spaces).items[0],line).toMatchObject({kind:'Review',day:'',amount:'',chosen:false});
 }
 expect(mixedPlan(['Submit assignment the day after tomorrow'],'2028-02-27',spaces).items[0].day).toBe('2028-02-29');
 expect(mixedPlan(['Exam in one week'],day,spaces.concat(spaces)).items[0].destination).toBe('');
});
