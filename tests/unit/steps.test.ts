import {expect,it} from 'vitest';
import {stepRequest,steps,safeStep,namedTask} from '../../src/lib/steps';
import {emptyData,type Task} from '../../src/lib/types';
const task={id:'1',workspace_id:'a',title:'Draft outline',done:false,version:2,project_id:null,priority:'High',due:null,milestone_id:null} as Task;
const day='2027-01-04';
const data={...emptyData(),tasks:[task]};
it('distinguishes explicit titles, focus and overwhelm',()=>{
 expect(stepRequest('Break this down?')).toEqual({kind:'prior'});
 expect(stepRequest('I’m overwhelmed')).toEqual({kind:'start'});
 expect(stepRequest('Help me get started on Draft outline')).toEqual({kind:'named',title:'draft outline'});
 expect(stepRequest('Add task Break this down')).toBeUndefined();
 expect(steps(task.title)[0]).toContain('main point');
 expect(steps('A'.repeat(160)).every(t=>t.length<=160)).toBe(true);
});
it('avoids guessing across workspaces and duplicate titles',()=>{
 expect(namedTask([task,task],'a','Draft outline')).toBeUndefined();
 expect(namedTask([task],'b','Draft outline')).toBeUndefined();
 expect(namedTask([task],'a','draft outline')).toBe(task);
});
it('checks edits, duplicates, queued retries, date and workspace',()=>{
 const source={task,day}, payload={title:'Outline paragraph'};
 expect(safeStep(source,'a',day,data,[],payload)).toBe(true);
 expect(safeStep(source,'a',day,data,[],{title:' DRAFT outline '})).toBe(false);
 expect(safeStep(source,'a',day,data,[],{...payload,project_id:'other'})).toBe(false);
 expect(safeStep(source,'b',day,data,[],payload)).toBe(false);
 expect(safeStep(source,'a','2027-01-05',data,[],payload)).toBe(false);
 expect(safeStep(source,'a',day,{...data,tasks:[{...task,version:3}]},[],payload)).toBe(false);
 expect(safeStep(source,'a',day,data,[{entity:'tasks',workspaceId:'a',entityId:'2',payload}],payload)).toBe(false);
});
