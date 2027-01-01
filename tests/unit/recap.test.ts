import {it,expect} from 'vitest';
import {intentions} from '../../src/lib/recap';
import {emptyData,type Task} from '../../src/lib/types';
const task={id:'a',workspace_id:'w',title:'Walk',version:1,done:false} as Task;
function pick(questions:string[],tasks:Task[]=[task]){
 return intentions(questions,{...emptyData(),tasks},'w');
}
it('links a unique current title only once and ignores other workspaces',()=>{
 expect(pick(['add task Walk','Mark walk done','add task WALK'],[task,{...task,workspace_id:'x'}]).items).toEqual([{id:'a',title:'Walk',goal:false}]);
});
it('skips stale, missing, deleted, ambiguous and local pending records',()=>{
 for(const rows of [[],[task,task],[{...task,done:true}],[{...task,version:0}],[{...task,workspace_id:'x'}]])
   expect(pick(['complete walk'],rows).items).toHaveLength(0);
});
it('cannot replay bulk, relative, paid or pronoun requests',()=>{
 expect(pick(['Complete all tasks','add task Walk tomorrow','I finished it','Do it again','Suggest Walk']).items).toHaveLength(0);
});
it('keeps the latest twenty questions and at most three links',()=>{
 expect(pick(['add task Walk',...Array(20).fill('hi')]).items).toHaveLength(0);
 const rows=['a','b','c','d'].map(title=>({...task,id:title,title}));
 expect(pick(rows.map(t=>'add task '+t.title),rows).items.map(i=>i.title)).toEqual(['d','c','b']);
});
