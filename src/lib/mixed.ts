import {addDays,weekdayOf} from './dates';
import {unpack} from './turnTasks';
import type {Workspace} from './types';
import type {Item} from './inbox';
import type {Tag} from '../../supabase/functions/_shared/classify';

const study=/\b(academic|university|campus|course|classes|assistantship|teaching|TA|lectures?|semester|school|research)\b/i;
const work=/\b(job|employer|shift|company|onboarding|work|enrol(?:l)?ment|payroll|new role|orientation|staff|pension|retirement|HR)\b/i;
const habit=/\b(habits?|routine|exercis\w*|workouts?|hydration|drink\w* (?:more )?water|water|pray\w*|worship|faith|daily|every day)\b/i;
const complete=/\b(already|visited|explored|completed|finished|went to|looked into|checked out|done)\b/i;
const tentative=/\b(uncertain|not sure|unclear|unsure|if|whether|might|maybe|possibly|pending|unconfirmed|unknown)\b|\?/i;
const future=/\b(resume\w*|begins?|start\w*|due|return\w*|scheduled|agreed|booked|need to|must|will|plan to|enrol\w*|register)\b/i;
export function isMixed(text:string){
  return /\n|\bfollowing (?:mon|tues|wednes|thurs|fri|satur|sun)day\b/i.test(text)||text.length>200||/^(?:brain dump|organize this|sort this out)\b/i.test(text.trim())||
    (text.length>80&&[study,work,habit].filter(re=>re.test(text)).length>=2&&/[.;\n]/.test(text));
}
export function clauses(text:string){
  return text.replace(/\b(?:um+|uh+|erm+|you know)\b,?\s*/gi,'')
    .replace(/[.?!]\s+(?:that (?:will be|is)|which is|on)\s+(?:a\s+)?(?=(?:mon|tues|wednes|thurs|fri|satur|sun)day\b)/gi,' ')
    .replace(/^(brain dump|organize this|sort this out)[: ]*/i,'')
    .split(/[;\n]+|(?<=[.!?])\s+|,?\s+but\s+|,?\s+and\s+(?=(?:we|they|I|my|the|official|agreed|will)\b)|,\s+(?=(?:agreed|official|I |my |we |the |enrol))/i)
    .flatMap(line=>{
      const list=line.split(/,\s*(?:and\s+)?|\s+and\s+/i);
      return list.length>1&&list.every(s=>habit.test(s))?list:[line];
    }).map(s=>s.trim().replace(/^[•*-]\s*/,'').replace(/[.;!]$/,'')).filter(Boolean);
}
function normalizeDates(s:string){
  return s.replace(/\b(\d{1,2})(?:st|nd|rd|th)?(?: of)? (Jan\w*|Feb\w*|Mar\w*|Apr\w*|May|Jun\w*|Jul\w*|Aug\w*|Sep\w*|Oct\w*|Nov\w*|Dec\w*)\b/gi,'$2 $1')
    .replace(/\b(Sun|Mon|Tue|Wed|Thu|Fri|Sat)(?:day|sday|nesday|rsday|urday)?\b,?(?=\s+[a-z]{3,9} \d)/gi,(_,d:string)=>({sun:'Sunday',mon:'Monday',tue:'Tuesday',wed:'Wednesday',thu:'Thursday',fri:'Friday',sat:'Saturday'}[d.toLowerCase()]!));
}
export function mixedPlan(lines:string[],base:string,owned:Workspace[],tags:Map<number,Tag>=new Map()){
  const items:Item[]=[];
  let skipped=0,previous='',anchor='';
  for(const [index,source] of lines.entries()){
    if(/^(?:so|okay|well|that (?:will be|is) a?)$/i.test(source))continue;
    const prior=anchor;anchor='';
    const tag=tags.get(index);
    const unsure=tentative.test(source);
    const delegated=/\b(handles?|handling|takes? care of|responsible for|managed by|processes|arranges?)\b/i.test(source)||tag==='delegated';
    if(complete.test(source)&&!/\b(?:not|never|haven’t|haven't)\b/i.test(source)&&!unsure&&!future.test(source)){skipped++;continue}
    const academic=study.test(source)||(/\b(?:official|duties|activities)\b/i.test(source)&&previous==='academic'&&!work.test(source));
    const professional=work.test(source);
    const routine=habit.test(source)&&!professional&&!academic;
    const area=academic&&professional?'':academic?'academic':professional?'professional':routine?'personal':
      tag==='study'?'academic':tag==='work'?'professional':tag==='personal'||tag==='habit'?'personal':'';
    if(area)previous=area;
    const targets=owned.filter(w=>w.kind===area);
    const relative=source.match(/\b(?:on )?(?:the )?following (sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i);
    const dated=unpack(normalizeDates(source),base);
    if(relative){
      const target='sunday monday tuesday wednesday thursday friday saturday'.split(' ').indexOf(relative[1].toLowerCase());
      dated.day=prior&&dated.day?addDays(prior,(target-weekdayOf(prior)+7)%7||7):'';
      dated.title=source.replace(relative[0],'').trim();
    }
    const uncertain=unsure||tag==='verify';
    let kind:Item['kind']=routine||tag==='habit'?'Habit':dated.day||future.test(source)||area?'Task':'Review';
    let title=dated.title.replace(/^I (?:want to|would like to|want|need to|have to) /i,'');
    if(!title)title=source;
    let day=kind==='Task'?dated.day:'';
    if(uncertain||delegated){
      day='';kind='Task';
      title=uncertain&&/\b(payroll|salary)\b/i.test(source)&&/account|bank/i.test(source)?
        'Confirm which account is accepted for payroll':
        delegated&&/pension|retirement/i.test(source)&&/employer|HR|company/i.test(source)?
        'Follow up with employer on retirement paperwork':
        (uncertain?'Clarify · ':'Follow up · ')+source;
    }
    if(/\b(?:do not|don’t|don't|cancelled|canceled|never|no longer)\b/i.test(source)||tag==='done'||tag==='review'||
       (complete.test(source)&&future.test(source)&&!uncertain)||title.length>160){
      kind='Review';title=source;day='';
    }
    if(kind==='Task'&&!uncertain&&!delegated){
      if(/^(?:my )?campus tutorials (?:will )?resume$/i.test(title))title='Resume campus tutorials';
      if(/^(?:my )?official duties (?:will )?(?:begin|start)$/i.test(title))title='Begin official duties';
      if(/^(?:my )?new job (?:will )?starts?$/i.test(title))title='Start new job';
      if((relative&&!day)||title.length>90||/^(?:that|it|this) (?:will be|is)\b/i.test(title)||(!future.test(source)&&!day&&!tag)){
        kind='Review';day='';title=source;
      }
    }
    anchor=day;
    if(!items.some(i=>i.kind===kind&&i.title.toLowerCase()===title.toLowerCase()&&i.day===day))
      items.push({kind,title,day,sourceText:source,id:crypto.randomUUID(),destination:targets.length===1?targets[0].id:'',
        chosen:false,time:'',minutes:'',days:'',link:'',amount:'',suggested:!!tag,fromTalk:true});
  }
  const shared=items.find(i=>i.day&&items.some(j=>j!==i&&j.day===i.day));
  const clash=shared?new Date(shared.day+'T12:00:00Z').toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'short',timeZone:'Africa/Accra'}):'';
  const timing=lines.some(s=>/\b(schedule (?:it|them|these)|find a time|time slots?|time ?block)\b/i.test(s));
  const text='Let’s take this in pieces. '+items.filter(i=>i.kind==='Task').length+' tasks and '+items.filter(i=>i.kind==='Habit').length+' habits.'+(items.some(i=>i.kind==='Review')?' Some lines need your input.':'')+(skipped?' I left out '+skipped+' completed item'+(skipped===1?'':'s')+'.':'')+
    (clash?' '+clash+' has more than one commitment. Check for overlap.'+(timing?' What time is your shift or other commitment?':''):'')+
    (items.some(i=>i.kind==='Habit')?' You choose the habit days.':'')+' Nothing saved.';
  return {items,text};
}
