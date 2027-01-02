import {addDays,weekdayOf} from './dates';
import {unpack} from './turnTasks';
import type {Workspace} from './types';
import type {Item} from './inbox';
import type {Tag} from '../../supabase/functions/_shared/classify';

const study=/\b(academic|assignment|exam|dissertation|university|campus|course|classes|assistantship|teaching|TA|lectures?|semester|school|research)\b/i;
const work=/\b(job|client|manager|employer|shift|company|onboarding|work|enrol(?:l)?ment|payroll|new role|orientation|staff|pension|retirement|HR)\b/i;
const habit=/\b(habits?|routine|exercis\w*|workouts?|hydration|drink\w* (?:more )?water|water|pray\w*|worship|faith|daily|every day)\b/i;
const complete=/\b(already|collected|submitted|picked up|paid|filed|visited|explored|completed|finished|went to|looked into|checked out|done)\b/i;
const tentative=/\b(uncertain|not sure|unclear|unsure|if|whether|might|maybe|possibly|pending|unconfirmed|unknown)\b|\?/i;
const future=/\b(resume\w*|begins?|start\w*|due|return\w*|scheduled|agreed|booked|need to|have to|must|will|plan to|enrol\w*|register)\b/i;
export function isMixed(text:string){
  return (/[.;\n]\s*\S/.test(text)&&/\b(day after tomorrow|in \d+ (?:days?|weeks?)|following day|next day)\b/i.test(text))||/\n|\bfollowing (?:mon|tues|wednes|thurs|fri|satur|sun)day\b/i.test(text)||text.length>200||/^(?:brain dump|organize this|sort this out)\b/i.test(text.trim())||
    (text.length>80&&[study,work,habit].filter(re=>re.test(text)).length>=2&&/[.;\n]\s*\S/.test(text));
}
export function clauses(text:string){
  return text.replace(/\b(?:um+|uh+|erm+|you know)\b,?\s*/gi,'')
    .replace(/[.?!]\s+(?:that (?:will be|is)|which is|on)\s+(?:a\s+)?(?=(?:mon|tues|wednes|thurs|fri|satur|sun)day\b)/gi,' ')
    .replace(/^(brain dump|organize this|sort this out)[: ]*/i,'')
    .split(/[;\n]+|(?<=[.!?])\s+|,?\s+(?:but|and then|then)\s+|,?\s+and\s+(?=(?:we|they|I|my|the|official|agreed|will|need to|have to|must)\b)|,\s+(?=(?:agreed|official|I |my |we |the |enrol))/i)
    .flatMap(line=>{
      const list=line.split(/,\s*(?:and\s+)?|\s+and\s+/i);
      return list.length>1&&list.every(s=>habit.test(s))?list:[line];
    }).map(s=>s.trim().replace(/^[•*-]\s*/,'').replace(/[.;!]$/,'')).filter(Boolean);
}
function normalizeDates(s:string){
  return s.replace(/\b(\d{1,2})(?:st|nd|rd|th)?(?: of)? (Jan\w*|Feb\w*|Mar\w*|Apr\w*|May|Jun\w*|Jul\w*|Aug\w*|Sep\w*|Oct\w*|Nov\w*|Dec\w*)\b/gi,'$2 $1')
    .replace(/\b(Sun|Mon|Tue|Wed|Thu|Fri|Sat)(?:day|sday|nesday|rsday|urday)?\b,?(?=\s+[a-z]{3,9} \d)/gi,(_,d:string)=>({sun:'Sunday',mon:'Monday',tue:'Tuesday',wed:'Wednesday',thu:'Thursday',fri:'Friday',sat:'Saturday'}[d.toLowerCase()]!));
}
function resolveDate(source:string,base:string,prior:string){
  const line=normalizeDates(source);
  const relative=/\b(?:the )?day after tomorrow\b|\bin (\d{1,3}|one|two|three|four|five|six|seven) (days?|weeks?)\b|\b(?:the )?(?:following|next) day\b/gi;
  const matches=[...line.matchAll(relative)];
  if(!matches.length)return unpack(line,base);
  const [phrase,count,unit]=matches[0];
  const n=Number(count)||'zero one two three four five six seven'.split(' ').indexOf(count?.toLowerCase());
  const days=count?n*(/^week/i.test(unit)?7:1):2;
  const day=count||/tomorrow/i.test(phrase)?days>0&&days<=365?addDays(base,days):'':prior&&addDays(prior,1);
  if(!day||/\b(?:within|before|after|around|about|until|not)\s+in\b/i.test(line)||matches.length!==1)return {title:source,day:''};
  return unpack(line.replace(relative,day),base);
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
    const dated=resolveDate(source,base,prior);
    const amountLine=/^(expense|income)\s*:?\s*GHS\s*(\d{1,10}(?:\.\d{1,2})?)\s+(?:for\s+)?([^\d]+)$/i.exec(source);
    const monetary=/\b(?:income|expense|GHS)\b/i.test(source);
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
    let amount='',destination=targets.length===1?targets[0].id:'';
    if(monetary){
      kind='Review';title=source;day='';destination='';
      if(amountLine&&Number(amountLine[2])>0&&!/\b(?:or|and|not|cancel|about|around|GHS|today|tomorrow|\w+day|yesterday|next|last|every|paid|already)\b/i.test(amountLine[3])&&!unsure&&!tag){
        kind=amountLine[1].toLowerCase()==='expense'?'Expense':'Income';
        amount=amountLine[2];title=amountLine[3].trim();
        const personal=owned.filter(w=>w.kind==='personal');
        if(personal.length===1)destination=personal[0].id;
        else {kind='Review';amount='';title=source}
      }
    }else if(kind==='Task'&&!day&&!uncertain&&!delegated&&/\b(?:\w+day|today|tomorrow|next|yesterday|last|days?|weeks?|\d{4}-\d\d-\d\d|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w* \d{1,2}(?:st|nd|rd|th)?)\b/i.test(normalizeDates(source))){
      kind='Review';title=source;
    }
    anchor=day;
    if(!items.some(i=>i.kind===kind&&i.title.toLowerCase()===title.toLowerCase()&&i.day===day&&i.destination===destination&&i.amount===amount))
      items.push({kind,title,day,sourceText:source,id:crypto.randomUUID(),destination,
        chosen:false,time:'',minutes:'',days:'',link:'',amount,suggested:!!tag,fromTalk:true});
  }
  const shared=items.find(i=>i.day&&items.some(j=>j!==i&&j.day===i.day));
  const clash=shared?new Date(shared.day+'T12:00:00Z').toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'short',timeZone:'Africa/Accra'}):'';
  const timing=lines.some(s=>/\b(schedule (?:it|them|these)|find a time|time slots?|time ?block)\b/i.test(s));
  const text='Let’s take this in pieces. '+items.filter(i=>i.kind==='Task').length+' tasks and '+items.filter(i=>i.kind==='Habit').length+' habits.'+(items.some(i=>i.amount)?' Money drafts need separate Personal review.':'')+(items.some(i=>i.kind==='Review')?' Some lines need your input.':'')+(skipped?' I left out '+skipped+' completed item'+(skipped===1?'':'s')+'.':'')+
    (clash?' '+clash+' has more than one commitment. Check for overlap.'+(timing?' What time is your shift or other commitment?':''):'')+
    (items.some(i=>i.kind==='Habit')?' You choose the habit days.':'')+' Nothing saved.';
  return {items,text};
}
