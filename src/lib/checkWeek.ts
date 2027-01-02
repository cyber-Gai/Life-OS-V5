import {addDays,weekdayOf} from './dates';
import type {Habit,HabitLog} from './types';
import {isDue} from './habits';

export function checkWeek(now:number,clock:string,mode:string,ws:string,habits:Habit[],logs:HabitLog[]){
 if(!/^(0[6-9]|1[0-9]|20):[0-5][0-9]$/.test(clock))return [];
 const today=new Date(now).toISOString().slice(0,10);
 const habit=habits.find(h=>'habit:'+h.id===mode&&h.workspace_id===ws);
 return Array.from({length:7},(_,i)=>addDays(today,i)).filter(day=>{
  if(Date.parse(day+'T'+clock+':00Z')<=now+60000)return false;
  if(mode==='daily')return true;
  if(mode==='weekdays')return weekdayOf(day)%6!==0;
  return habit&&isDue(habit,day)&&!logs.some(l=>l.workspace_id===ws&&l.day===day&&l.habit_id===habit.id&&l.done);
 }).map(day=>day+'T'+clock);
}
