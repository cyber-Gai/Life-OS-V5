// Ephemeral conversation cues only. No transcript, provider or mutation access.
type Topic='energy'|'pressure'|'decision'|'win'|'company';
export type Cue={topic:Topic;mode:'ask'|'listen'|'tip'|'example';until:number;left:number};
const tips:Record<Topic,[string,string]>={
  energy:['Try a short pause before deciding what to do. Then ask what really needs your energy today.','For example, take five minutes away from the screen. When you come back, choose one thing to finish or deliberately leave for later.'],
  pressure:['Separate what has a real consequence today from what just feels loud. Start with one thing in the first group.','Try finishing this sentence. “If I only manage one thing today, I want it to be ___ because ___.”'],
  decision:['Which option is easiest to reverse? If you can, test that one on a small scale before committing.','For example, before choosing a whole course, try one lesson. What’s the equivalent for your choice?'],
  win:['Take a second to name what helped. That gives you something to try again next time.','Try “One thing I did that helped was ___.” It can be as small as asking for help.'],
  company:['Start with one sentence about what you wish were different. We can take it from there.','Try “The part I keep coming back to is ___.” You can leave the rest open.']
};
export function listen(input:string,last?:Cue,now=Date.now()){
  const s=input.trim().toLowerCase().replace(/’/g,"'").replace(/\s+/g,' ').replace(/[.!?]+$/,'');
  if(!s)return;
  const prior=last&&last.until>now&&last.left>0?last:undefined;
  const topic=prior?.topic??'company';
  function say(text:string,kind?:Topic,mode:Cue['mode']='ask',reset=false){
    const cue=kind?{topic:kind,mode,until:reset||!prior?now+600000:prior.until,left:reset||!prior?4:prior.left-1}:undefined;
    return {text,cue,chat:true as const};
  }
  if(/^(?:(?:can|could|would) you |please )?(?:remember|forget|save (?:that|this) (?:to|in) memory|make a note of|don't forget)\b/.test(s))
    return say('I haven’t changed your saved note. Open Memory → Saved memory to review, edit or delete it. You decide what stays.');
  if(/^(?:(?:can|could|would) you |please )?(?:send |email |transfer |pay |delete |cancel (?:my|all) |book |schedule |remind me|set (?:an? )?(?:alarm|reminder))/.test(s))
    return say('I can’t do that from Talk. Nothing changed. If you want a reminder on your task list, try “Add task” followed by a title.');
  if(/^(?:hi|hey|hello|good (?:morning|afternoon|evening))(?:[ ,]+gai)?$|^(?:gai[, ]+)?(?:are you there|how are you|can we talk|keep me company)$/.test(s))
    return say('Hey, I’m here. How’s your day going?','company','ask',true);
  if(/^(thanks|thank you|that helped|thanks gai|thank you gai|that helps)$/.test(s))return say('Anytime. We can leave it there for now.');
  if(/^(?:i(?: am|'m| feel| have been) (?:so |really |a bit |very )?(?:tired|exhausted|drained|worn out|burnt out)|no energy|tired|exhausted)\b/.test(s))
    return say('That sounds draining. We can slow down. Do you want to talk about it or try one small idea?','energy','ask',true);
  if(/^(?:i(?: am|'m| feel) (?:so |really |a bit )?(?:stressed|lonely|anxious|sad|frustrated|worried|overwhelmed)|(?:it'?s been |i had |i've had )?a (?:hard|rough|long|bad) day|not (?:great|good|so good)|too much going on)\b/.test(s))
    return say('I’m sorry it’s been hard. Would it help to let it out, or would you like a practical idea?','pressure','ask',true);
  if(/^(?:i (?:can't decide|need to choose|am torn)|i'm torn|help me (?:choose|decide))\b/.test(s))
    return say('What are you choosing between, and what matters most to you here?','decision','ask',true);
  if(/^(?:i (?:have good news|got it done|had a good day|did it)|pretty good|great|good news|i'm happy)\b/.test(s))
    return say('That’s good to hear! What part are you happiest about?','win','ask',true);
  if(/^(?:just listen|just vent|just talk|listen|no advice|(?:i )?(?:just )?(?:want|need) to (?:talk|vent)|let me vent|talk about it)$/.test(s))
    return say('I’m listening. What would you like to get off your chest?',topic,'listen');
  if(/^(?:any advice|some advice|advice|what would help|(?:give me |try )?(?:an? |one |one small |a practical )?idea|what (?:would you suggest|do you think)|help me think it through|what should i do about (?:it|that))$/.test(s))
    return say(tips[topic][0],topic,'tip');
  if(/^(?:why|how|like what|what do you mean|can you explain that|(?:give me )?an example|for example|make it simpler)$/.test(s)&&prior)
    return prior.mode==='ask'?say('I meant we can talk it through without trying to solve it, or I can offer one idea. Which sounds better?',topic,'listen'):prior.mode==='listen'?say('I meant you can tell me as much or as little as you want.',topic,'listen'):say(tips[topic][1],topic,'example');
  if(prior&&/^(?:yes|no|maybe|i don't know|not sure|i'm not sure)$/.test(s))
    return say('We don’t have to decide now. What’s the one part you keep thinking about?',topic,'listen');
  if(prior&&!input.includes('?')&&/^(?:it'?s |i |my |because |mostly |the |there |work |i'm |i've |we |between |either )/.test(s)&&!/\b(?:send|pay|delete|add|create|complete|mark|remember|forget|schedule)\b/.test(s))
    return say(prior.mode==='listen'?(prior.left%2?'What do you wish someone understood about that?':'Take your time. What else would you like to say?'):topic==='decision'?tips.decision[0]:topic==='win'?'What made that possible?':'Which part of that feels hardest right now?',topic,prior.mode==='listen'?'listen':'ask');
}
