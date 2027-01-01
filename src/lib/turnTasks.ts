import {addDays,isDay,weekdayOf} from './dates';
import type {Item} from './inbox';

export function turnRequest(text:string){
  return /^(?:let['’]?s |(?:can|could|would) you |please )?(?:(?:make|turn|convert|put|add|create) (?:all (?:of )?)?(?:those|them|these|the above)(?: plans| items)? (?:into |as |to )?(?:my )?tasks|add (?:those|them|these))(?: please)?[.!?]*$/i.test(text.trim().replace(/\s+/g,' '));
}
const weekdays='sunday monday tuesday wednesday thursday friday saturday'.split(' ');
const months='jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
const stamp=/\b(?:today|tomorrow|sunday|monday|tuesday|wednesday|thursday|friday|saturday|\d{4}-\d\d-\d\d|(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{1,2}(?:st|nd|rd|th)?(?:,? \d{4})?)\b/gi;

export function unpack(line:string,base:string){
  const raw={title:line,day:''};
  if(/\b(?:next|every|weekly|monthly|daily|or|except|not|instead|maybe|after|before|last|each)\b/i.test(line))return raw;
  const tokens=line.match(stamp)??[];
  if(!tokens.length||tokens.length>2)return raw;
  const token=tokens.at(-1)!.toLowerCase();
  const weekday=weekdays.indexOf(token);
  const month=months.indexOf(token.slice(0,3));
  let day=token;
  if(token==='today')day=base;
  if(token==='tomorrow')day=addDays(base,1);
  if(weekday>=0)day=addDays(base,(weekday-weekdayOf(base)+7)%7);
  if(month>=0){
    const [d,y]=token.match(/\d+/g)!;
    day=[y||base.slice(0,4),String(month+1).padStart(2,'0'),d.padStart(2,'0')].join('-');
  }
  if(!isDay(day)||day<base)return raw;
  if(tokens.length===2&&(!line.includes(tokens.join(' '))||weekdays.indexOf(tokens[0].toLowerCase())!==weekdayOf(day)))return raw;
  const title=line.replace(stamp,'').replace(/\s+/g,' ').trim().replace(/^(?:on|by) | (?:on|by)$/gi,'').trim();
  return title?{title,day}:raw;
}

export function turnTasks(source:string,base:string):Item[]{
  const parts=source.replace(/^(?:i (?:have|have got)|i['’]ve got) (?:some|several|a few|four|4) plans[.:, ]+/i,'')
    .split(/(?:[;\n]+|[.!?]\s+|,\s+(?!\d{4}\b|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* \d)|\s+and\s+(?=(?:i |my |then )))/i)
    .flatMap(s=>s.split(/\s+and\s+/i).every(x=>x.match(stamp))?s.split(/\s+and\s+/i):[s])
    .map(s=>s.trim().replace(/^(?:and |then |[-•] |\d+[.)] )+/i,'').replace(/[.!]+$/,'').replace(/(day), (?=[a-z]+ \d)/i,'$1 ')).filter(Boolean);
  return [...new Set(parts)].map(line=>({
    ...unpack(line,base),kind:'Task',id:crypto.randomUUID(),chosen:false,fromTalk:true,
    time:'',minutes:'',amount:'',link:'',days:''
  }));
}
