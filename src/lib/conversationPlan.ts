import {clauses,mixedPlan} from './mixed';
import type {Workspace} from './types';

export function wantsPlan(s:string){
 return !/^(brain dump|organize this|sort this out)\b/i.test(s.trim())&&
 /\b(?:plan|prioriti[sz]e|schedule|organise my|organize my|approval|before saving|help me (?:structure|manage))\b/i.test(s);
}
export function conversationPlan(input:string,base:string,spaces:Workspace[]){
 const lines:string[]=[], reminders:string[]=[];
 let morning=false,bank=false;
 const math:string[]=[];
 for(let s of clauses(input)){
  s=s.replace(/^(?:hi|hello|hey)(?: gai)?[,! ]*/i,'').replace(/^(?:and |please )+/i,'');
  if(!s||/^(?:hi|hey|hello|good morning|gai|thanks|thank you)[,.! ]*$/i.test(s))continue;
  if(/^(?:remind me|(?:set (?:a )?)?reminder)\b/i.test(s)){
   reminders.push(s.replace(/^(?:set (?:a )?)?reminder:?\s+/i,'Remind me '));continue;
  }
  if(/\b(?:bank|account)\b/i.test(s)&&/\b(?:already sorted|sorted out|already opened|resolved|all set)\b/i.test(s)&&!/\bnot\b/i.test(s)){bank=true;continue}
  if(/\b(?:GHS|received|spent)\b/i.test(s)||/GHS\d/i.test(s)){math.push(s);continue}
  if(/^(?:can you |could you |help me |i want you to )?(?:plan|help me plan|make a plan|prioriti[sz]e|organize my|give me|create a plan|do not save|don’t save|don't save|ask me|wait for|only suggest|for approval|approval only)\b/i.test(s))continue;
  if(/\b(?:that|same|the same) morning\b/i.test(s)){
   morning=true;
   s=s.replace(/\b(?:that|the same|same) morning\b/i,'').trim();
   const prior=lines.length?mixedPlan([lines[lines.length-1]],base,spaces).items[0]?.day:'';
   if(prior&&!/\b(?:\w+day|tomorrow|next|\d)\b/i.test(s))s+=' '+prior;
  }
  if(!/^(?:nothing|no changes|no actions|don’t|do not|without approval|before you|don't|what would|what should|how much|show me|suggest a|please ask|draft only)\b/i.test(s))lines.push(s);
 }
 const {items}=mixedPlan(lines,base,spaces);
 const dated=items.filter(i=>i.kind==='Task'&&i.day).sort((a,b)=>a.day.localeCompare(b.day));
 const parts:string[]=[];
 const fmt=(d:string)=>new Date(d+'T12:00Z').toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short',timeZone:'Africa/Accra'});
 const clash=dated.find((i,n)=>dated[n+1]?.day===i.day);
 if(clash)parts.push('I’d sort out '+fmt(clash.day)+' first. Two commitments may overlap. What time does each start?');
 else if(morning)parts.push('Which morning is the errand for, and when does work start?');
 else parts.push('Let’s make this manageable. Here’s how I’d approach it.');
 for(const i of dated.slice(0,6))parts.push(fmt(i.day)+' · '+i.title);
 if(bank)parts.push('Banking is sorted. I left it off your list.');
 const habits=items.filter(i=>i.kind==='Habit');
 if(habits.length)parts.push('Start small with '+habits[0].title+'. Choose days for the '+habits.length+' habit drafts in Actions.');
 const amounts=math.join(' ');
 const matches=[...amounts.matchAll(/\bGHS\s*(\d{1,9})(?:\.(\d{1,2}))?(?![\d.,]\d|\w)/gi)];
 if(math.length){
  const cents=matches.map(m=>Number(m[1])*100+Number((m[2]??'').padEnd(2,'0')));
  if(matches.length===2&&/\b(?:if|suppose|imagine|hypothetical\w*|assume|say)\b/i.test(input)&&
    /received?.*spent/i.test(amounts)&&!/\b(?:not|never|or|fee|fees|plus|minus)\b/i.test(amounts)&&amounts.replace(/GHS\s*\d+(?:\.\d+)?/gi,'').search(/\d/)===-1)
   parts.push('In that example, GHS '+(cents[0]/100).toFixed(2)+' − GHS '+(cents[1]/100).toFixed(2)+' = GHS '+((cents[0]-cents[1])/100).toFixed(2)+'.');
  parts.push('No Money entries drafted.');
 }
 if(reminders.length>1)parts.push('Please give one reminder at a time.');
 const conflict=clash?fmt(clash.day)+' · '+dated.filter(i=>i.day===clash.day).slice(0,2).map(i=>i.title).join(' and '):undefined;
 return {conflict,lines,summary:parts.join('\n')+'\nNothing saved or scheduled.',reminder:reminders.length===1?reminders[0]:undefined};
}
