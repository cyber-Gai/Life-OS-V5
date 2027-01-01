import {it,expect} from 'vitest';
import {checkIn} from '../../src/lib/checkin';
import type {Snapshot} from '../../src/lib/across';
const day='2027-01-01',now=Date.parse(day);
function row(id:string,due:string,offset:number):Snapshot{
 return {space:{id,name:id,kind:'personal'},age:1,counts:{due:0,late:0,events:1,goals:0,milestones:0},
  priorities:[{id,title:id,due,rank:1,goal:true}],windows:[{start:now+offset,end:now+60000}]};
}
it('combines current Ghana windows once and ignores ended overlaps',()=>{
 const rows=[row('a','2027-01-02',0),row('b','2026-12-31',1000)];
 const c=checkIn(rows,day,now);
 expect(c.pick?.id).toBe('b');
 expect(c.clash?.time).toMatch(/00:00/);
 expect(checkIn(rows,day,now+60000).clash).toBeUndefined();
 expect(checkIn(rows,day,now+1).key).toBe(c.key);
});
it('suppresses stale records, partial calendar claims and distant deadlines',()=>{
 const a=row('a','2027-01-02',0),b=row('b','2026-12-31',0);
 b.age=15;
 const c=checkIn([a,b],day,now);
 expect(c.due).toBe('due tomorrow');
 expect(c.coverage).toContain('Unchecked');
 expect(c.clash).toBeUndefined();
 expect(checkIn([row('x','2027-01-04',0)],day,now).pick).toBeUndefined();
});
