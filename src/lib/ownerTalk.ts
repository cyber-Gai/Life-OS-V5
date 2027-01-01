import type {Workspace} from './types';
export function preferredSpace(list:Workspace[],last?:string){
  return (list.find(w=>w.id===last)??list.find(w=>w.kind==='personal')??list[0])?.id??'';
}

export function suggestedSpace(title:string,list:Workspace[]){
  const match=list.filter(w=>w.name.trim()&&(' '+title.toLowerCase().replace(/[^\p{L}\p{N} ]/gu,' ')+' ').includes(' '+w.name.toLowerCase()+' '));
  if(match.length)return match.length===1?match[0]:undefined;
  const hints=[
    ['academic',/\b(lecture|coursework|study|exam|thesis|assignment|seminar)\b/i],
    ['professional',/\b(client|office|shift|work|staff)\b/i],
    ['personal',/\b(laundry|groceries|housework|home|shopping)\b/i]
  ] as const;
  const options=list.filter(w=>hints.some(([kind,re])=>w.kind===kind&&re.test(title)));
  return options.length===1?options[0]:undefined;
}
