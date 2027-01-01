import {it,expect} from 'vitest';
import {reminder,canQueue,pendingReminders,marker} from '../../src/lib/reminder';
import type {Task} from '../../src/lib/types';
const day='2026-12-31';
const r={day,due:'2027-01-01',title:'Pack'};
it('uses Ghana calendar dates across years and supports both word orders',()=>{
 for(const s of ['Remind me tomorrow to Pack','Please remind me to Pack tomorrow','Remind me on Friday to Pack','Remind me 2027-01-01 to Pack'])
  expect(reminder(s,day)).toEqual(r);
 expect(reminder('Check back with me Friday',day)).toEqual({...r,title:'Check in'});
 expect(reminder('What did I ask you to remind me about?',day)).toBe('list');
});
it.each(['Thursday','tomorrow to call at five','tomorrow to check in hourly','to pack every Friday','tomorrow at 9am to pack','every Friday','tomorrow to do it','2026-01-01 to pack','2027-02-29 to pack','to pack next Friday','to pack','tomorrow to check that task','today to pack on Friday'])('clarifies %s',s=>{
 expect(reminder('Remind me '+s,day)).toBe('clarify')
});
it('uses current marked open tasks only and checks queued duplicates and rollover',()=>{
 const t={title:marker+'Pack',workspace_id:'w',done:false,due:r.due} as Task;
 expect(pendingReminders([t,{...t,done:true},{...t,workspace_id:'other'},{...t,title:'Unmarked'}],'w')).toEqual([t]);
 expect(canQueue(r,'w',day,[t],[])).toBe(false);
 expect(canQueue(r,'w',day,[],[{workspaceId:'w',entity:'tasks',payload:{title:'pack',due:r.due}}])).toBe(false);
 expect(canQueue(r,'w',r.due,[],[])).toBe(false);
 expect(canQueue(r,'w',day,[],[])).toBe(true);
});
