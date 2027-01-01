import {it,expect} from 'vitest';
import {dialoguePlan,horizon} from '../../src/lib/planner';
import {followUp,type Snapshot} from '../../src/lib/across';
import {emptyData,type Data} from '../../src/lib/types';
const now=Date.parse('2027-01-04T00:10:00Z');
const data={...emptyData(),tasks:[{workspace_id:'a',due:'2027-01-08',priority:'High',id:'t',title:'Draft outline'}]} as unknown as Data;
function space(id:string):Snapshot{
 return {space:{id,name:id,kind:'personal'},age:0,busy:[],counts:{goals:0,late:0,due:0,events:0,milestones:0}};
}
it('bounds Ghana planning through Sunday and keeps local dialogue free',()=>{
 expect(horizon('2027-01-04',true)).toBe('2027-01-10');
 expect(horizon('2027-01-10',true)).toBe('2027-01-10');
 expect(followUp('Help me plan my day')).toBe('day');
 expect(followUp('What about the week?')).toBe('week');
 expect(dialoguePlan([space('a')],data,'a',now,false,true).task).toBeUndefined();
});
it('checks other workspace conflicts and the selected preference',()=>{
 const b=space('b');
 b.busy=[{start:Date.parse('2027-01-04T07:30Z'),end:Date.parse('2027-01-04T09:00Z')}];
 const plan=dialoguePlan([space('a'),b],data,'a',now,true,true,'morning');
 expect(plan.text).toMatch(/09:00|9:00/);
 expect(plan.text).toContain('Availability unverified');
 expect(plan.task?.id).toBe('t');
});
it('does not promise time when offline, stale, excluded or missing',()=>{
 for(const rows of [[],[space('a'),{...space('b'),age:15}],[space('a'),{...space('b'),busy:undefined}]])
  expect(dialoguePlan(rows,data,'a',now,true,true).text).not.toContain('Consider 30');
 expect(dialoguePlan([space('a')],data,'a',now,true,false).task).toBeUndefined();
});
it('calls out a competing workspace before the local task',()=>{
 const b=space('Study');
 b.nextDue='2027-01-05';
 b.counts!.milestones=1;
 const plan=dialoguePlan([space('a'),b],data,'a',now,true,true);
 expect(plan.text).toContain('Check Study before committing');
 expect(plan.text).toContain('1 milestone · earliest due 2027-01-05');
});
