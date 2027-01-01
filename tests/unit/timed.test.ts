import {it,expect} from 'vitest';
import {timed} from '../../src/lib/timed';
import {emptyData} from '../../src/lib/types';
import {alarm} from '../../supabase/functions/push/policy';
const data=emptyData();
const make=(s:string)=>timed('Remind me '+s,'2027-01-01','a',data);
it('uses explicit Ghana minutes only',()=>{
 expect(make('to pack tomorrow at 8am')).toMatchObject({title:'pack',when:'2027-01-02T08:00'});
 expect(make('Monday at 12pm to pack')).toMatchObject({when:'2027-01-04T12:00'});
 for(const phrase of ['to pack tomorrow at 8','to pack next Monday at 8am','to pack at 8am','daily at 8am','to pack today at 8am or 9am'])expect(typeof make(phrase)).toBe('string');
 expect(alarm('2027-01-01T08:00',Date.parse('2027-01-01T10:00Z'))).toBeUndefined();
});
it('matches only an exact unique active habit in scope',()=>{
 const h={workspace_id:'b',title:'Walk',active:true,id:'1',weekdays:[],version:1};
 data.habits=[h];
 const ask=()=>make('about my habit Walk tomorrow at 7pm');
 expect(typeof ask()).toBe('string');
 data.habits.push({...h,workspace_id:'a'});
 expect(ask()).toMatchObject({source:'Habit',title:'Walk'});
 data.habits.push({...h,workspace_id:'a',id:'3'});
 expect(typeof ask()).toBe('string');
});
it('keeps purpose dates separate from the single trigger',()=>{
 for(const phrase of ['on Sunday at 5pm to prepare for Monday at the studio.', 'Sunday at 5:00 PM, to prepare for Monday at the studio','to prepare for Monday at the studio on Sunday at 17:00']){
  expect(make(phrase)).toMatchObject({title:'prepare for Monday at the studio',when:'2027-01-03T17:00'});
 }
 expect(make('today at 8pm to pack for tomorrow')).toMatchObject({title:'pack for tomorrow',when:'2027-01-01T20:00'});
 for(const phrase of ['Sunday or Monday at 5pm to pack','Sunday at 5pm to pack on Monday','to prepare for Monday at 5pm','Sunday at 5pm to prepare for Monday at 7am'])expect(typeof make(phrase)).toBe('string');
});
