import {expect,it} from 'vitest';
import {checkWeek} from '../../src/lib/checkWeek';
import type {Habit,HabitLog} from '../../src/lib/types';
const now=Date.parse('2027-01-01T07:00Z');
const week=(time:string,mode='daily')=>checkWeek(now,time,mode,'a',[],[]);
it('bounds Ghana repeats and excludes past and quiet dates',()=>{
 expect(week('08:00')).toHaveLength(7);
 expect(week('07:00')).toHaveLength(6);
 for(const bad of ['05:59','21:00','12:60',''])expect(week(bad)).toEqual([]);
 expect(week('08:00','weekdays')).toEqual([1,4,5,6,7].map(d=>'2027-01-0'+d+'T08:00'));
});
it('isolates habit days and omits checked occurrences',()=>{
 const h={workspace_id:'a',id:'h',active:true,weekdays:[5,1]} as Habit;
 const log={workspace_id:'a',habit_id:'h',day:'2027-01-01',done:true} as HabitLog;
 expect(checkWeek(now,'08:00','habit:h','a',[h],[log])).toEqual(['2027-01-04T08:00']);
 expect(checkWeek(now,'08:00','habit:h','b',[h],[])).toEqual([]);
});
