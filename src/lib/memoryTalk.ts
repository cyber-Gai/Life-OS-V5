import {preference} from './planner';

export type Request={kind:'show'}|{kind:'remove';activity?:string}|{kind:'add';note:string}|{kind:'clarify'};

export function memoryRequest(input:string):Request|undefined {
  const s=input.toLowerCase().trim().replace(/\s+/g,' ').replace(/[.!?]+$/,'')
    .replace(/^(?:can you |could you |would you )?(?:please )?/,'');
  if(/^(what do you remember(?: about me)?|show (?:me )?(?:my |the )?(?:saved )?(?:memory|note)|what have you saved about me)$/.test(s))return {kind:'show'};
  const remove=/^(?:forget|remove|delete) (?:that|my|the) (?:(study|work|focus|time) )?preference$/.exec(s);
  if(remove)return {kind:'remove',activity:remove[1]};
  const match=/^remember (?:that )?(?:i )?(?:(study|work|focus) best (?:in (?:the )?|during (?:the )?)|prefer )?(morning|afternoon|evening)s?$/.exec(s);
  if(match)return {kind:'add',note:match[1]?'I '+match[1]+' best in '+match[2]+'s':'Prefer '+match[2]+'s'};
  if(/^(remember|forget|save (?:this|that) (?:to|in) memory|delete (?:my |that )?memory)\b/.test(s))return {kind:'clarify'};
}

export function reviewNote(request:Request,note:string|null){
  if(request.kind==='add'){
    if(note)return {text:note===request.note?'That’s already in your note.':'You already have a note. I’ll leave it intact. Close this review to edit it yourself.'};
    return {text:'Does this capture it? Edit the preference before you confirm.',add:request.note};
  }
  if(!note)return {text:'You haven’t saved a note in this workspace.'};
  if(request.kind==='remove'){
    if(!preference(note)||(request.activity&&request.activity!=='time'&&!note.toLowerCase().startsWith('i '+request.activity+' best in ')))return {text:'I can’t isolate one preference in this note. Close this review to edit it yourself.'};
    return {text:'Remove this entire preference across devices? Your chat history stays as it is.',remove:true};
  }
  return {text:'Here’s the private note you saved for this workspace. It stays out of AI unless you choose to share it.'};
}
