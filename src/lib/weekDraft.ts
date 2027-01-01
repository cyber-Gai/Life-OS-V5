import {addDays} from './dates';
import {turnTasks} from './turnTasks';
import type {Item} from './inbox';

export function weeklyRequest(s:string){
  return /^(?:(?:can|could|would) you )?(?:please )?(?:design|make|build|plan|prepare|create|draft|organize|turn|give me|put together)\b/i.test(s.trim()) &&
    /\b(?:weekly|week|seven[- ]day|7[- ]day)\b/i.test(s) && /\b(?:tasks|to-dos)\b/i.test(s)&&
    !/\b(?:don't|do not|without tasks|cancel|delete)\b/i.test(s);
}

// A movable seven-day outline. No free/busy claims or external calendar access.
export function weekDraft(s:string,day:string):Item[]{
  const extra=s.split(/(?:[.!?;]\s+|,?\s+(?=i (?:have|need to|must) ))/i).slice(1)
    .map(part=>part.trim().replace(/^i (?:have|need to|must) /i,'')).filter(Boolean).join(';');
  const explicit=extra?turnTasks(extra,day):[];
  const ideas=['Choose one priority for the week','Take the first small step on that priority',
    'Finish one loose end','Check progress and adjust the plan','Make time for a neglected errand',
    'Prepare what you need for next week','Review the week and choose what to carry forward'];
  const suggested=ideas.flatMap((title,i)=>{
    const due=addDays(day,i);
    if(explicit.some(item=>item.day===due))return [];
    return [{...turnTasks(title,day)[0],title,day:due,weeklyIdea:true}];
  });
  const habits:Item[]=/\bhabits?\b/i.test(s)&&!/\b(?:no|without|skip) (?:healthy )?habits/i.test(s)?
    ['Take a short movement break','Wind down away from screens before bed'].map(title=>({
      ...turnTasks(title,day)[0],kind:'Habit',weeklyIdea:true,days:''
    })):[];
  return [...explicit,...suggested,...habits];
}
