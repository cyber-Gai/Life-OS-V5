import {expect,it} from 'vitest';
import {turnRequest,turnTasks} from '../../src/lib/turnTasks';
it('recognizes task references without accepting unrelated instructions',()=>{
  for(const s of ['Let’s make them into tasks','add those','make these tasks','turn those into tasks'])expect(turnRequest(s)).toBe(true);
  expect(turnRequest('do not add those')).toBe(false);
});
it('keeps ambiguous dates editable and never creates time or recurrence',()=>{
  for(const item of turnTasks('Wash every Sunday; Shop Sunday Jan 4; Paint next Friday; Call Jan 32','2027-01-01')){
    expect(item).toMatchObject({day:'',time:'',days:'',chosen:false,kind:'Task'});
  }
});
