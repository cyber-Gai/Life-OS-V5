import {it,expect} from 'vitest';
import {completion,matches,unchanged} from '../../src/lib/complete';
import type {Task} from '../../src/lib/types';
const day='2027-01-04';
const task:Task={id:'1',title:'Read book',workspace_id:'w',version:1,done:false,due:day,priority:'High',project_id:null,milestone_id:null};
const data=[task,{...task,id:'2',due:'2027-01-03'},{...task,id:'3',done:true},{...task,id:'4',workspace_id:'other'}];
const find=(s:string,rows=data)=>matches(completion(s)!,rows,'w',day);
it('scopes today and explicit overdue separately',()=>{
 expect(find('Check all my tasks today as done')).toEqual([task]);
 expect(find('Please mark all overdue tasks done')).toEqual([data[1]]);
 expect(find('Complete my tasks today',[])).toEqual([]);
 expect(find('Mark all tasks across workspaces done')).toEqual([]);
});
it('keeps duplicate titles ambiguous and requires exact match',()=>{
 expect(find('Complete task Read book')).toHaveLength(2);
 expect(find('Mark Read book as done',[task])).toEqual([task]);
 expect(find('Complete Read')).toEqual([]);
});
it('requires current unchanged task',()=>{
 expect(unchanged(task,data,'w')).toBe(true);
 for(const change of [{version:2},{done:true},{due:null},{title:'New'},{workspace_id:'other'}])
   expect(unchanged(task,[{...task,...change}],'w')).toBe(false);
});
