import {Qwen} from './Qwen';
import {conversationPlan,wantsPlan} from './lib/conversationPlan';
import {Research} from './Research';
import {timed,type Timed} from './lib/timed';
import {PushPilot} from './PushPilot';
import {MixedReview,type Mixed} from './MixedReview';
import {clauses,isMixed} from './lib/mixed';
import {suggestedSpace} from './lib/ownerTalk';
import {weeklyRequest,weekDraft} from './lib/weekDraft';
import {ChatContext} from './ChatContext';
import {connection,restricted,safeLine,validLines,type Line} from '../supabase/functions/_shared/talk';
import {turnRequest,turnTasks} from './lib/turnTasks';
import {useTalkViewport} from './useTalkViewport';
import {enabled,privateTopic} from './lib/talkMode';
import {reminder,pendingReminders,marker,type Reminder} from './lib/reminder';
import {AiReview,type SelectedNote} from './AiReview';
import {memoryRequest,type Request} from './lib/memoryTalk';
import {listen,type Cue} from './lib/listen';
import {stepRequest,steps,namedTask,type Source} from './lib/steps';
type Answer=Reply & {alert?:Timed;conflict?:string;mixed?:Mixed;failure?:string;withNote?:boolean;ai?:boolean;reminder?:Reminder;source?:Source;cue?:Cue;chat?:boolean};
import {Recap} from './Recap';
import {Across} from './Across';
import {snapshots,recent,followUp,type AcrossProps} from './lib/across';
import {planningClock,planningZone} from './lib/dates';
import {agendaEnabled} from './lib/types';
import {dialoguePlan,horizon,focusSlot,dailyPlan} from './lib/planner';
import {completion,matches,unchanged} from './lib/complete';
import type {Task} from './lib/types';
import {localDay} from './lib/planner';
import { Owl } from './marks';
import type { Preference } from './lib/planner';
import './gai.css';
import { WebSearch } from './WebSearch';
import { Memory } from './Memory';
import { Planner, TaskPreview } from './Planner';
import { useEffect, useState, useRef } from 'react';
import { reply, type Reply } from './lib/gai';
import type { KV } from './lib/kv';
import type { Data, Workspace } from './lib/types';
import type { Actions } from './views';

import { supabase } from './lib/supabase';

const memoryEnabled=(import.meta.env.VITE_GAI_MEMORY === 'true' || (import.meta.env.PROD && import.meta.env.VITE_GAI_MEMORY === undefined));
const available = import.meta.env.VITE_GAI_ENABLED === 'true';
type Turn = { question: string; answer: string; at?:number; shared?:boolean; origin?:string; cue?:Cue };
// Only text survives in-app navigation. The account-scoped key dies on sign-out.
const sessionText=new WeakMap<KV,Map<string,Turn[]>>();

export function Gai({ reviewTurn,uid,createReminder,createStep,owned,visit,today,complete,openTasks,initialDump, workspace, data, create, kv, children }: AcrossProps & {
  uid:string;createReminder:(r:Reminder)=>Promise<void>;
  createStep:(source:Source,payload:Record<string,unknown>)=>Promise<void>;
  today:()=>void; complete?: (row:Task)=>Promise<void>; openTasks:()=>void;
  reviewTurn:(items:ReturnType<typeof turnTasks>)=>boolean;
  initialDump:boolean; children?:React.ReactNode;
  workspace: Workspace; data: Data; create: Actions['create']; kv: KV;
}) {
  const key = 'gai:v1:' + workspace.id;
  const [permitted,allow]=useState<string[]>([]);
  const sentAt=useRef(0);
  useEffect(()=>{
    let ticket=0;
    function check(){
      const n=++ticket;
      allow([]);
      if(!complete)return;
      kv.get<string[]>('gai:context:excluded').then(hidden=>{
        if(ticket===n&&(!hidden||Array.isArray(hidden))&&!hidden?.includes(workspace.id))
          allow(owned.filter(w=>!hidden?.includes(w.id)).map(w=>w.id));
      }).catch(()=>{});
    }
    check();window.addEventListener('gai-spaces',check);
    return ()=>{ticket++;window.removeEventListener('gai-spaces',check)};
  },[kv,workspace.id,owned,!!complete]);
  const [history, setHistory] = useState<Turn[]>([]);
  const editor = useRef<HTMLTextAreaElement>(null);
  const [input, setInput] = useState('');
  useEffect(()=>{
    const el=editor.current;
    if(!el)return;
    el.style.height='auto';
    el.style.height=Math.min(134,el.scrollHeight+2)+'px';
  },[input]);
  const [response, setResponse] = useState<Answer>();
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [warning, setWarning] = useState('');

  const [remember, setRemember] = useState(false);
  const [local,choose] = useState<Preference>();
  const confirming = useRef(false);
  const [request,requestNote]=useState<Request>();
  const noteIntent=memoryRequest(input);
  const [memory, selectMemory] = useState<SelectedNote>();
  const [preview,previewAI]=useState(false);
  const [sol,setSol]=useState(false);
  const modeKey='gai:paid:v1:'+uid+':'+workspace.id;
  const [opted,setOpted]=useState(()=>enabled(modeKey));
  const remote=!!complete&&available&&opted;
  const contextKey=modeKey+':context';
  function preference(){
    try{const n=Number(localStorage.getItem(contextKey));return [2,4,6].includes(n)?n:0}catch{return 0}
  }
  const [limit,setLimit]=useState(preference);
  const [lines,setLines]=useState<Line[]>([]);
  const generation=useRef(0);
  function forgetContext(){generation.current++;setLines([])}
  function configure(n:number){
    if(n===-1){forgetContext();return}
    generation.current++;
    try{
      localStorage.setItem(contextKey,String(n));
      setLimit(n);setLines(old=>n?old.slice(-n):[]);
    }catch{setLimit(0);setLines([]);setModeError('Context paused. Device storage unavailable.')}
  }
  useEffect(()=>{if(!remote)forgetContext()},[remote]);
  const [modeError,setModeError]=useState('');
  function toggleMode(){
    if(!complete)return;
    if(!remote&&!confirm('Enable AI mode in '+workspace.name+' on this device? Each broader message you send goes to OpenAI and may cost money. Up to six recent eligible Talk messages from this session may accompany Luna questions. Change or disable this in Context. Local commands stay free. No background requests. $3 monthly app cap. Turn off anytime.'))return;
    setSol(false);selectMemory(undefined);previewAI(false);
    try{
      if(remote){forgetContext();localStorage.removeItem(modeKey)}
      else{if(localStorage.getItem(contextKey)===null)configure(6);localStorage.setItem(modeKey,'on')}
      setModeError('');setOpted(enabled(modeKey));
    }catch{setOpted(false);setModeError('AI paused. Device preference unavailable.')}
    editor.current?.focus({preventScroll:true});
  }
  useEffect(()=>{
    const sync=()=>{if(preference()!==limit){forgetContext();setLimit(Math.min(preference(),limit))}if(!enabled(modeKey)){setOpted(false);previewAI(false);selectMemory(undefined);setSol(false)}};
    window.addEventListener('storage',sync);window.addEventListener('pageshow',sync);
    return ()=>{window.removeEventListener('storage',sync);window.removeEventListener('pageshow',sync)};
  },[modeKey,limit]);
  const [pending, setPending] = useState(false);
  const active = useRef<AbortController>();

  useEffect(() => () => active.current?.abort(), []);

  const [review,show]=useState<{rows:Task[];day:string}>();
  const [selected,pick]=useState<string[]>([]);
  const follow=reminder(input,localDay())?'reminder':followUp(input);
  const [recap,setRecap]=useState<'screen'|'device'>();
  const [panel,display]=useState(false);
  const focus=useRef<{task:Task;day:string;week?:boolean}>();
  const lastAction=useRef('');
  const intent=completion(input);
  const [question,setQuestion]=useState("");
  const why=!(remote&&response?.ai)&&!!question && /^(?:why[?!. ]*$|why (?:can|did|do|not)|how come\b|what do you mean|can you explain (?:that|why))/i.test(input.trim());
  const localCommand=/^(summary|show my tasks|what(['’]s| is) open[?]?|(?:please +)?(?:add|create) +(?:a +)?(task|goal)\b.*)$/i.test(input.trim());
  const [cloud,setCloud]=useState<{revision:string|null}>();
  const [turns,setTurns]=useState<Turn[]>(()=>sessionText.get(kv)?.get(key)??[]);
  // Cross-space bubbles are display-only. Never pass them to history,
  // recap, action resolution, memory or the provider context buffer.
  const elsewhere=!complete||cloud?[]:owned.flatMap(w=>w.id===workspace.id||!permitted.includes(w.id)?[]:
    (sessionText.get(kv)?.get('gai:v1:'+w.id)??[]).filter(t=>t.shared).map(t=>({...t,origin:w.name})));
  const threadTurns=[...turns,...elsewhere].sort((a,b)=>(a.at??0)-(b.at??0)).slice(-20);
  const chat=!review&&!intent&&!localCommand&&(!follow||follow==='clarify')?listen(input,response?.cue??(!question?threadTurns.at(-1)?.cue:undefined)):undefined;
  const privateRequest=!!noteIntent||!!chat&&!chat.cue;
  const recentTurn=useRef<{text:string;day:string}>();
  const convert=turnRequest(input);
  const resetTurn=/^(?:reset|start over|new topic|never mind|nevermind|forget that list|clear context)[.!]?$/i.test(input.trim());
  const privateText=restricted(input)||(!connection(input)&&privateTopic(input));
  const quickGreeting=/^(?:(?:hi|hey|hello|good morning|good evening)(?:[ ,]+gai)?|just listen|thanks|thank you)[.!? ]*$/i.test(input.trim());
  const weekly=weeklyRequest(input);
  const mixed=!review&&!convert&&!resetTurn&&isMixed(input);
  const planning=mixed&&wantsPlan(input);
  const aboutPlan=!review&&response?.mixed&&response.conflict&&
    /^(?:when(?: exactly| is that)?|what time|which (?:two|ones?|day|commitments)|what overlaps|which (?:one )?first|what about (?:work|the errand))[?.!]*$/i.test(input.trim());
  const paid=!aboutPlan&&!mixed&&!weekly&&!convert&&!resetTurn&&remote && !!input.trim() && !response?.draft && !quickGreeting && !privateText && !privateRequest && !follow && !localCommand && !intent && !why && !review;
  function dismiss(){
    lastAction.current='Review canceled. Nothing queued.';
    show(undefined);pick([]);setResponse({text:lastAction.current});
  }
  async function finish(){
    if(!review || !complete || confirming.current || !selected.length)return;
    confirming.current=true;
    setBusy(true);
    const results:string[]=[];
    try {
      for(const row of review.rows.filter(t=>selected.includes(t.id))){
        try {
          if(localDay()!==review.day || !unchanged(row,data.tasks,workspace.id))throw Error();
          await complete(row);
          results.push('Queued · '+row.title);
        }catch{results.push('Unconfirmed · '+row.title)}
      }
      lastAction.current=results.slice(0,5).join('\n')+'\nCheck Plan for sync status.';
      setResponse({text:results.join('\n')+'\nCheck sync and Plan before retrying any changed or pending tasks.'});
      show(undefined);pick([]);
    }finally{confirming.current=false;setBusy(false)}
  }

  const canSync=!!complete && import.meta.env.VITE_GAI_CONVERSATION==='true';

  const [cloudNotice,notify]=useState('');
  const tools=useRef<HTMLDetailsElement>(null);

  const keepKey='gai:keep-cloud:v1:'+workspace.id;
  const [keep,setKeep]=useState(false);
  useEffect(()=>{
    if(!canSync)return;
    const controller=new AbortController();
    setBusy(true);
    void kv.get<boolean>(keepKey).then(async enabled=>{
      if(controller.signal.aborted||enabled!==true)return;
      setKeep(true);
      await resume('restore',controller.signal);
    }).catch(()=>{
      if(!controller.signal.aborted)notify('History setting unavailable. Saving is off for this visit.');
    }).finally(()=>{if(!controller.signal.aborted)setBusy(false)});
    return ()=>controller.abort();
  },[canSync,kv,keepKey]);

  async function currentOwner(){
    const {data,error}=await supabase.auth.getSession();
    if(error||data.session?.user.id!==uid)throw Error();
  }
  async function disableKeep(){
    setCloud(undefined);setRecap(undefined);
    if(keep){
      try{await kv.del(keepKey);setKeep(false)}
      catch{notify('Saving paused here. Could not remove the device setting. Retry before leaving.');return false}
    }
    return true;
  }
  async function stopSaving(){
    setBusy(true);
    if(await disableKeep())notify('Saving stopped. Saved chat remains available.');
    setBusy(false);
  }
  async function resume(mode:'visit'|'keep'|'restore'='visit',signal?:AbortSignal){
    if(!canSync||busy||pending||review||response?.draft)return;
    if(mode!=='restore'&&!(mode==='keep'&&cloud)&&(question||turns.length) && !confirm('Replace this screen with saved chat? Unsynced exchanges will leave this view.'))return;
    setBusy(true);
    try{
      if(mode==='keep'&&cloud){
        await currentOwner();
        await kv.set(keepKey,true);
        setKeep(true);notify('History on · '+workspace.name);return;
      }
      await currentOwner();
      if(signal?.aborted)return;
      const {data:row,error}=await supabase.from('gai_conversation').select('revision,turns')
        .eq('workspace_id',workspace.id).eq('actor',uid).abortSignal(signal??new AbortController().signal).maybeSingle();
      if(error)throw error;
      await currentOwner();
      if(signal?.aborted)return;
      if(mode==='keep'){await kv.set(keepKey,true);setKeep(true)}
      if(mode==='restore'&&await kv.get<boolean>(keepKey)!==true){setKeep(false);return}
      if(signal?.aborted)return;
      const prior:Turn[]=row?.turns??[];
      focus.current=undefined;lastAction.current='';display(false);setRecap(undefined);
      requestNote(undefined);setTurns(prior.slice(0,-1));
      const last=prior.at(-1);
      sentAt.current=0;forgetContext();recentTurn.current=undefined;
      setQuestion(last?.question??'');
      setResponse(last?{text:last.answer}:undefined);
      setSol(false);selectMemory(undefined);
      setCloud({revision:row?.revision??null});
      notify('');
      if(tools.current)tools.current.open=false;
    }catch{
      if(!signal?.aborted){setCloud(undefined);notify('Could not continue saved chat. Saving paused. Check Memory to retry.')}
    }finally{if(!signal?.aborted)setBusy(false)}
  }
  async function saveCloud(turn?:Turn){
    if(!cloud||!canSync)return;
    await currentOwner();
    if(turn&&keep&&await kv.get<boolean>(keepKey)!==true){setKeep(false);throw Error()}
    const {data:rev,error}=await supabase.rpc('change_gai_conversation',{
      ws:workspace.id,expected:cloud.revision,operation:turn?'append':'clear',...turn
    });
    if(error||!rev)throw Error();
    setCloud({revision:rev});
  }
  async function erase(){
    if(!cloud?.revision||busy||pending||review||response?.draft||
      !confirm('Erase saved chat for this workspace across devices? Separate local history and saved memory stay intact.'))return;
    setBusy(true);
    try{
      if(!await disableKeep())return;
      await saveCloud();
      requestNote(undefined);setCloud(undefined);forgetContext();setTurns([]);focus.current=undefined;lastAction.current='';display(false);setRecap(undefined);setQuestion('');setResponse(undefined);notify('Saved chat erased.');
    }catch{setCloud(undefined);notify('Erase unconfirmed. Reload saved chat before retrying.')}
    finally{setBusy(false)}
  }

  async function ask(approved=false) {
    if(active.current)return;
    if(paid&&(!navigator.onLine||!enabled(modeKey))){
      if(!enabled(modeKey))setOpted(false);
      setModeError('Check your connection and AI mode. Nothing sent.');return;
    }
    setModeError('');
    if(paid&&(memory||sol)&&!approved){previewAI(true);return}
    if(approved&&(!paid||!navigator.onLine))return;
    if (!input.trim() || busy || pending || response?.draft) return;
    const contextual=paid&&!memory&&!sol&&limit>0&&preference()===limit&&safeLine(input);
    const context=contextual?lines:[];
    if(!contextual)forgetContext();
    const epoch=generation.current;
    const controller = new AbortController();
    active.current = controller;
    if(question){
      const previous=screenTurn();
      setTurns(old=>[...old,previous].slice(-19));
    }
    sentAt.current=cloud||remember?0:Date.now();
    const previous=recentTurn.current;
    recentTurn.current=mixed||weekly||convert||resetTurn||noteIntent||review||intent||localCommand||follow||why||/^(?:hi|hey|hello|thanks|thank you|ok|okay|yes|no|cancel|stop)[.!? ]*$/i.test(input.trim())?undefined:{text:input,day:localDay()};
    setQuestion(noteIntent&&!mixed?'Private memory request':input);
    requestNote(undefined);
    if(aboutPlan&&response?.mixed){
      const sameDay=response.mixed.base===localDay();
      setResponse({...response,text:sameDay
        ?response.conflict+'. That’s a possible overlap. What time does each start, and how long will the first take?'
        :'The day changed. Please check the original dates before planning again.'});
      recentTurn.current=undefined;
      active.current=undefined;
      setInput('');setSol(false);selectMemory(undefined);
      return;
    }
    setResponse(undefined);
    setPending(true);
    try {
      let result: Answer;
      display(false);setRecap(undefined);
      const priorFocus=focus.current;
      const fresh=!!complete&&navigator.onLine&&recent(kv,workspace.id,Date.now());
      const valid=priorFocus&&fresh&&localDay()===priorFocus.day&&unchanged(priorFocus.task,data.tasks,workspace.id);
      if(!why&&follow!=='when'||!valid)focus.current=undefined;
      const requestReminder=reminder(input,localDay());
      const alert=import.meta.env.VITE_PUSH_PUBLIC&&timed(input,localDay(),workspace.id,data);
      if(alert&&!review&&!planning){
        result={chat:true,...(!complete||!fresh?{text:'Reconnect in an owned workspace and refresh before setting a reminder.'}:typeof alert==='string'?{text:alert}:{text:'Review one iPhone reminder',alert})};
      }else if(mixed){
        const base=localDay();
        const plan=planning?conversationPlan(input,base,owned.filter(w=>permitted.includes(w.id))):undefined;
        const one=plan?.reminder&&import.meta.env.VITE_PUSH_PUBLIC&&complete&&fresh?timed(plan.reminder,base,workspace.id,data):undefined;
        result={chat:true,text:(plan?.summary??'')+(plan?.reminder&&typeof one!=='object'?' Please give the reminder separately with a day, time and label.':''),
          conflict:plan?.conflict,alert:typeof one==='object'?one:undefined,mixed:{lines:plan?.lines??clauses(input),base,planning}};
      }else if((weekly||convert)&&!review){
        const items=weekly?weekDraft(input,localDay()):previous&&previous.text===question?turnTasks(previous.text,previous.day):[];
        if(!items.length)result={chat:true,text:'I don’t have a fresh list in this chat. Send the plans together, then say “add those”.'};
        else if(!reviewTurn(items))result={chat:true,text:'Check Actions for existing drafts, room in the inbox and workspace access. I didn’t add anything.'};
        else{
          result={chat:true,text:weekly?'I drafted a week starting today in Actions. Your stated times stay in task titles. Choose habit days and check dates before saving.': 'I put your words in Actions for review. Check dates and workspaces, then select just what you want. Nothing saved yet.'};
          editor.current?.blur();mode(true);setSol(false);selectMemory(undefined);
          requestAnimationFrame(()=>{const box=room.current?.querySelector<HTMLElement>('.proposal');box?.scrollIntoView({block:'start',behavior:'instant'})});
        }
      }else if(resetTurn&&!review)result={chat:true,text:'Let’s start fresh. Existing drafts are still in Actions.'};
      else if(requestReminder&&!review){
        const day=localDay();
        const open=pendingReminders(data.tasks,workspace.id);
        if(!complete)result={text:'Reconnect in a workspace you own to check follow-ups.'};
        else if(requestReminder==='list'){
          const items=open.slice(0,5).map(t=>(t.due!<day?'Overdue · ':t.due===day?'Today · ':'')+t.due+' · '+t.title.slice(marker.length));
          result={text:(fresh?'':'Cached list · may be out of date. ')+workspace.name+' · '+open.length+' open follow-ups. '+(items.length?'Here’s what’s coming up.':'Nothing marked Follow-up here.')+'\n'+items.join('\n')+(open.length>5?'\nSee Plan for the rest.':'')+'\nCheck Today on the due date. No background alerts.'};
        }else if(requestReminder==='clarify')result={text:'Which day and what should I put on your list? Try “Remind me tomorrow to pack”. For a specific day use YYYY-MM-DD. For an iPhone alert include a time like 8am. No repeats.'};
        else if(!recent(kv,workspace.id,Date.now()))result={text:'I need a recent task list to check for duplicates. Reconnect and try again.'};
        else result={text:'Review follow-up',reminder:requestReminder,draft:{entity:'tasks',title:marker+requestReminder.title}};
      }else if(noteIntent){
        result={chat:true,text:review?'Finish or cancel the open review first.':
          noteIntent.kind==='clarify'?'I haven’t changed your note. I can review a simple preference like “Remember I study best in mornings”. For anything else, open Memory and choose what to save.':
          !memoryEnabled||!complete?'I can only review memory in a verified workspace you own.':
          'Review your private note in Memory. Nothing changes without confirmation.'};
        if(complete&&memoryEnabled&&!review&&noteIntent.kind!=='clarify'){
          requestNote(noteIntent);
          if(tools.current)tools.current.open=true;
        }
      }else if(chat&&!paid){
        result=chat;
      }else if(follow==='steps'&&!review){
        const request=stepRequest(input);
        const day=localDay();
        const task=request?.kind==='prior'?(valid?priorFocus?.task:undefined):
          request?.kind==='named'?namedTask(data.tasks,workspace.id,request.title):
          dailyPlan(data,workspace.id,day).find(t=>!t.due||t.due<=day);
        if(!fresh)result={text:'Let’s pause here. Reconnect in a workspace you own so I can check the current tasks.'};
        else if(!task)result={text:request?.kind==='start'?'One small thing is enough. What would you like to tackle? Try “Break down” and an open task title.':
          'Which open task in '+workspace.name+'? Try “Break down” and its exact title. If two titles match, check Plan first.'};
        else result={source:{task,day},text:'You don’t have to finish it all now. For “'+task.title+'”, try just the first step. Pick any idea to edit it as a separate task.'};
      }else if(follow==='resume'&&!review){
        if(complete)setRecap('screen');
        result={text:complete?'Let’s pick up in '+workspace.name+'.':'Reconnect in a workspace you own to check earlier requests.'};
      }else if(follow==='context'&&!review){
        result={text:'For focus I use open tasks and local events in '+workspace.name+'. '+(local?'You chose '+local+'s.':'No time preference selected.')+' Change this in Memory. Manage workspace summaries in Actions. These replies stay here.'};
      }else if(follow==='when'&&!review){
        if(!priorFocus)result={text:'I’m missing the task. Ask “What’s next?” and we’ll find a starting point.'};
        else if(!valid||!agendaEnabled)result={text:'I can’t verify the task or schedule. Reconnect and check Today first.'};
        else if(priorFocus.week!==undefined){
          const now=Date.now(),day=priorFocus.day,week=priorFocus.week;
          const rows=await snapshots(kv,owned,workspace.id,data,day,now,horizon(day,week)).catch(()=>[]);
          const plan=dialoguePlan(rows,data,workspace.id,now,week,navigator.onLine,local);
          const time=plan.text.split('\n').find(line=>line.startsWith('Consider 30 minutes'));
          result={text:plan.task?.id===priorFocus.task.id&&time?time+' Local schedules only. Nothing booked.':'I can’t verify a time across these workspaces. Check Today and your other calendars first.'};
        }
        else{
          const slot=focusSlot(data,workspace.id,Date.now(),planningZone,local);
          const window=local?'your '+local+' preference':'today’s daytime hours';
          result={text:slot?'How about '+planningClock(slot.start)+' Ghana time for 30 minutes on “'+priorFocus.task.title+'”? That fits '+window+' and avoids local events here. Check your other plans first. Nothing booked.':
            'I can’t fit 30 minutes into '+window+' around local events today. Want to check Today together?'};
        }
      }else if(follow==='finished'&&!review){
        if(!priorFocus||!complete)result={text:'Which task did you finish? Tell me “Complete task” followed by its title so we can check it together.'};
        else if(!valid)
          result={text:'That suggestion is out of date. Let’s check Plan before changing anything.'};
        else{
          show({rows:[priorFocus.task],day:priorFocus.day});pick([]);
          result={text:'Nice work! Is this the one? Select it and confirm to mark it done in '+workspace.name+'.'};
        }
      }else if(follow==='status'){
        result={text:review?'The review is open. '+selected.length+' selected. Nothing queued from it yet.':
          lastAction.current||'No action result in this session. A saved preview cannot confirm a change. Check Plan.'};
      }else if(follow==='recap'){
        const prior=[...turns.map(t=>t.question),question].reverse().slice(0,5).find(q=>q&&!followUp(q));
        result={text:prior?'You asked “'+prior.slice(0,200)+'”. I can review it again if you restate it.':'No recent question here. Continue a saved conversation from Memory.'};
      }else if(follow==='clarify'){
        result={text:review?'Select exact tasks and use Confirm completion, or Cancel.':'Which task? Use its exact title or ask me to review tasks due today. I won’t repeat a past action.'};
      }else if(follow==='across'&&!review){
        display(!!complete);
        result={text:complete?'Here’s the local workspace overview. Open a space to check details.':'Reconnect to verify ownership before comparing workspaces.'};
      }else if((follow==='day'||follow==='week')&&!review){
        const now=Date.now(),day=localDay(0,new Date(now)),week=follow==='week';
        const rows=complete?await snapshots(kv,owned,workspace.id,data,day,now,horizon(day,week)).catch(()=>[]):[];
        const plan=dialoguePlan(rows,data,workspace.id,now,week,navigator.onLine,local);
        if(controller.signal.aborted)return;
        if(plan.task)focus.current={task:plan.task,day,week};
        result={text:plan.text};
      }else if(follow==='focus'&&!review){
        const day=localDay();
        const next=dailyPlan(data,workspace.id,day).find(t=>!t.due||t.due<=day);
        if(fresh&&next)focus.current={task:next,day};
        result={text:!complete?'Reconnect to verify this workspace.':!fresh?'I haven’t verified this list recently. Reconnect and check Today before picking a task.':
          (next?'Let’s take one thing at a time. I’d start here in '+workspace.name+' · '+next.title+' ('+(next.due??'undated')+', '+next.priority+')':'I don’t see a due or undated task here. Want to get an idea out of your head? Try Brain dump.')+
          (local?' Your selected '+local+' preference is in the daily plan.':'')+(next?' Ask “When?” for a possible time.':'')};
      }else if(why&&response?.failure){
        result={chat:true,text:response.failure+' I didn’t retry or switch models. Nothing was added. You can ask for a weekly schedule as tasks locally.'};
      }else if(why){
        const reason=review ? 'I need your selection and confirmation before changing any task. The list uses the local snapshot for '+workspace.name+'.' :
          priorFocus&&!valid?'That suggestion needs a fresh task check. Open Today first.':
          priorFocus?.week!==undefined?'I chose the earliest open task deadline in this workspace within the plan. Other workspaces contribute counts and local event times. I haven’t checked Google Calendar.':
          priorFocus ? 'I look at overdue tasks first, then today, then undated tasks. Within each group I start with higher priority. “'+priorFocus.task.title+'” came first in that snapshot. Does it fit your day?' :
          !question ? 'What would you like me to explain?' :
          completion(question) ? 'I only match open tasks in this workspace. Today uses Ghana time and excludes overdue tasks. Check Plan for other dates or duplicate titles.' :
          response?.chat?'Which part would you like me to explain? I can only go by what you tell me here.':
          'Which part do you mean? I can explain a local suggestion here. For an AI follow-up, include the details you want to share in your next message.';
        result={text:reason};
      }else if(review && /^cancel[.!]?$/i.test(input.trim())){
        dismiss();result={text:'Review canceled. Nothing queued.'};
      }else if(review && !intent){
        result={text:'Confirm your selection or cancel the review before starting another request.'};
      }else if(intent){
        show(undefined);pick([]);
        const day=localDay();
        const rows=complete?matches(intent,data.tasks,workspace.id,day):[];
        const scope=workspace.name+' · '+(intent.kind==='today'?'Due today':intent.kind==='overdue'?'Overdue':'Exact title')+' · '+day+' Ghana';
        if(!complete)result={text:'I need a verified workspace you own. Reconnect or switch workspace.'};
        else if(intent.kind==='clarify')result={text:'Which tasks? Try “Mark my tasks due today as done” or “Complete task Buy milk”.'};
        else if(!rows.length)result={text:scope+'\nNo matching open tasks in this local snapshot. Check Plan or refresh after reconnecting.'};
        else if(intent.kind==='title' && rows.length!==1)result={text:'More than one open task has that title. Choose the right one in Plan.'};
        else {
          show({rows,day});
          result={text:scope+'\nSelect the tasks you finished. This local snapshot may be out of date.'};
        }
      }else if (paid && available) {
        setInput('');
        const { data: answer, error } = await supabase.functions.invoke('gai', {
          body: { workspace: workspace.id, message: input, ...(context.length?{context}:{}), rid: crypto.randomUUID(), ...(sol?{sol:true}:{}), ...(memory ? {memory:memory.revision} : {}) },
          signal: controller.signal,
        });
        if(error?.context?.status===429){
          forgetContext();
          setResponse({failure:'The request was blocked by the request or spending limit.',text:'The request or spending limit has been reached. Nothing retried. You can still use local chat.'});
          return;
        }
        if(error){
          const code=await error.context?.json?.().catch(()=>null);
          const reason=code?.category==='incomplete'?'The model stopped before finishing the answer.':
            code?.category==='format'?'The reply failed the safety and format checks.':
            code?.category==='timeout'?'The request exceeded the time limit.':
            code?.category==='provider'?'The provider rejected the request.':
            code?.category==='refusal'?'The model declined the request.':
            error.context?.status===413?'The conversation exceeded the input limit.':
            error.context?.status===401?'Your session needs to be refreshed.':
            'I couldn’t verify a usable reply from the AI service.';
          if(!controller.signal.aborted)setResponse({failure:reason,text:(sol?'Sol':'Luna')+' · '+reason+' Nothing retried. A sent request may count toward the limit.'});
          return;
        }
        if(typeof answer?.text !== 'string')throw Error();
        const draft = answer.draft;
        if (draft && (!['tasks','goals'].includes(draft.entity) || typeof draft.title !== 'string'
            || !draft.title.trim() || draft.title.length > 160)) throw Error();
        if(!controller.signal.aborted&&epoch===generation.current&&contextual&&preference()===limit&&enabled(modeKey)){
          const next:Line[]=[...context,{role:'user',content:input},{role:'assistant',content:answer.text}];
          while(next.length>limit||next.length&&!validLines(next))next.splice(0,2);
          setLines(draft?[]:next);
        }
        result = { text: answer.text, draft,ai:true,withNote:!!memory };
       } else if(remote&&privateText&&!localCommand)result={chat:true,text:'I kept that on this device. Try “Plan my day” for local priorities, or open the relevant workspace to check details.'};
      else if(localCommand){
        result=reply(input,data,workspace.id);
        if(complete&&!result.draft&&/^(summary|show my tasks|what)/i.test(input.trim())){
          display(owned.length>1);
          result.text=workspace.name+' · '+result.text;
        }
      }
      else result={chat:true,text:available?'I’m not sure what you mean yet. What would you like help with? For a broader question, turn on AI mode with just the details you want to share.':'I’m not sure what you mean yet. Are you looking for a listening ear or help with a task?'};
      if (controller.signal.aborted) return;
      setResponse(result);
      if(cloud && canSync && !result.chat && !follow && !why){
        try{await saveCloud({question:input,answer:result.text})}
        catch{setCloud(undefined);notify('Sync paused. Last save unconfirmed. Reload saved chat to check.')}
      }
      if (!result.chat && !follow && !why && remember && ready) await store([...history, { question: input, answer: result.text }].slice(-20));
      setInput('');
    } catch {
      if(!controller.signal.aborted)forgetContext();
      if (!controller.signal.aborted) setResponse({failure:'The connection or reply could not be verified.',text:'I couldn’t verify the reply. A sent request may count toward the limit. Nothing retried.'});
    } finally {
      if (active.current === controller) {
        active.current = undefined;
        setPending(false);
        setSol(false);
        selectMemory(undefined);
      }
    }
  }

  useEffect(() => {
    let current = true;
    kv.get<Turn[]>(key).then(saved => {
      if (current) { setHistory(saved ?? []); setReady(true); }
    }).catch(() => { if (current) setWarning('Local history unavailable. Reopen Gai to retry.'); });
    return () => { current = false; };
  }, [key, kv]);

  async function store(turns: Turn[]) {
    setBusy(true);
    try {
      if (turns.length) await kv.set(key, turns);
      else await kv.del(key);
      setHistory(turns);
      setWarning('');
    } catch { setWarning('Could not change local history.'); }
    finally { setBusy(false); }
  }

  async function confirmDraft(payload?: Record<string,unknown>) {
    const draft = response?.draft;
    if (!draft || busy || confirming.current) return;
    confirming.current = true;
    setBusy(true);
    setResponse(undefined);
    try {
      if(response?.reminder){
        if(!complete||!payload)throw Error();
        await createReminder({...response.reminder,title:String(payload.title),due:String(payload.due)});
        lastAction.current='Queued follow-up · '+payload.title+' · '+payload.due+' Ghana. Check sync in Plan. No background alerts.';
        setResponse({text:lastAction.current});return;
      }
      if(response?.source){
        if(!complete||!payload)throw Error();
        await createStep(response.source,payload);
      }else await create(draft.entity, payload ?? { title: draft.title });
      lastAction.current='Queued '+(draft.entity==='tasks'?'task':'goal')+' · '+String(payload?.title??draft.title)+'. Check sync in Plan.';
      setResponse({ text: 'Queued for sync. Check the sync status above.' });
    } catch { lastAction.current='Queue unconfirmed. Check Plan.';setResponse({ text: response?.reminder?'Follow-up unconfirmed. Check Plan for a duplicate, changed date or stale list.':response?.source?'Step unconfirmed. Check Plan for an existing task or changed details before retrying.':'Could not queue this item. Check the workspace before retrying.' }); }
    finally { confirming.current=false; setBusy(false); }
  }


  function screenTurn():Turn{
    const answer=response?.mixed?response.text||'Review closed. No drafts restored.':response?.draft?'Preview closed. No action restored.':response?.text??'Preview closed.';
    return {question,answer,at:sentAt.current,cue:response?.cue,shared:!response?.withNote&&!!sentAt.current&&!!complete&&!cloud&&!remember&&
      !!(response?.cue||response?.ai)&&!response?.draft&&!response?.source&&safeLine(question)&&safeLine(answer)};
  }
  const [dump,mode]=useState(initialDump);

  useEffect(()=>{
    const cache=sessionText.get(kv)??new Map<string,Turn[]>();
    const visible=question&&response?[...turns,screenTurn()]:turns;
    cache.set(key,visible.slice(-20));sessionText.set(kv,cache);
  },[kv,key,turns,question,response]);
  const suggestion=response?.draft&&!response.source&&!response.reminder&&complete?
    suggestedSpace(response.draft.title,owned.filter(w=>permitted.includes(w.id))):undefined;
  const stream=useRef<HTMLDivElement>(null);
  const room=useRef<HTMLElement>(null);
  useTalkViewport(room,stream,dump);
  useEffect(()=>{
    if(!dump && stream.current) stream.current.scrollTop=tools.current?.open && (!question||request)?0:stream.current.scrollHeight;
  },[question,response,dump,recap,permitted]);
  return <section ref={room} className="gai chatRoom">
    {preview&&paid&&<AiReview message={input} sol={sol} memory={memory} saving={!!cloud||remember}
      cancel={()=>{previewAI(false);setSol(false);selectMemory(undefined)}}
      edit={()=>{previewAI(false);editor.current?.focus()}}
      send={()=>{previewAI(false);void ask(true)}}/>}
    <header className="gaiIntro"><Owl/><h1>Gai</h1>
      <button disabled={busy||pending||!!review||!!response?.draft} onClick={today}>Today</button>
      <button title="Ask Gai" aria-pressed={!dump} onClick={()=>{requestNote(undefined);mode(false);if(tools.current)tools.current.open=false}}>Talk</button>
      <button onClick={()=>{mode(false);if(tools.current)tools.current.open=true;requestAnimationFrame(()=>{if(stream.current)stream.current.scrollTop=0})}}>Memory</button>
      <button title="Brain dump" aria-pressed={dump} disabled={!!review||pending||busy||!!response?.draft} onClick={()=>{requestNote(undefined);mode(true);setSol(false);selectMemory(undefined)}}>Actions</button>
    </header>
    <div className="thread" hidden={!dump}>{complete&&<Research key={uid+workspace.id} name={workspace.name} review={reviewTurn}/>}{children}</div>
    <div className="thread" aria-label="Conversation" role="region" tabIndex={0} hidden={dump} ref={stream}>
      {complete&&permitted.length>1&&<small>Gai · {permitted.length} workspaces · Actions default to {workspace.name}</small>}
      <details ref={tools} className="tools"><summary>Daily plan · Memory · History</summary>
    {memoryEnabled && complete &&
      <Memory request={request} name={workspace.name} close={()=>{requestNote(undefined);if(tools.current)tools.current.open=false}} local={local} choose={choose} workspace={workspace.id} remote={remote} selected={memory} select={selectMemory} pending={pending} />}
    {complete&&<Qwen key={uid+workspace.id}/>}
    <Planner local={local} data={data} workspace={workspace.id} />
    {import.meta.env.VITE_SEARCH_ENABLED === "true" && <WebSearch workspace={workspace.id} />}
    {canSync && <section className="syncChat"><h3>Private chat · {workspace.name}</h3>
      <p>Save the latest 20 eligible exchanges in this workspace, including canceled previews. AI replies and direct requests can be saved. Local check-ins, listening, follow-ups and earlier device history stay out. Saved chat is never added to AI context.</p>
      <label><input type="checkbox" checked={keep} disabled={busy||pending||!!review||!!response?.draft}
        onChange={e=>void (e.target.checked?resume('keep'):stopSaving())}/> Keep my chat history on</label>
      <p>Automatically continue on this browser after reopening or signing back in. Choose separately on each device and workspace. Turning off stops saving here and keeps saved chat.</p>
      <button disabled={busy||pending||!!review||!!response?.draft} onClick={()=>void resume()}>{cloud?'Reload saved chat':keep?'Retry saved chat':'Continue & save across devices'}</button>
      {!cloud&&!keep&&<small>Continue once saves until you leave Gai.</small>}
      {cloud && <>
        {!keep&&<button disabled={pending||busy} onClick={stopSaving}>Stop saving</button>}
        <button disabled={pending||busy||!!review||!!response?.draft||!cloud.revision} onClick={erase}>Erase saved chat</button>
      </>}
    </section>}
    <p><label><input type="checkbox" disabled={!ready || pending || busy}
      checked={remember} onChange={e => setRemember(e.target.checked)} /> Save requests and replies on this device while Gai is open</label></p>
    <p>Local check-ins and follow-ups stay out of saved history. Save up to 20 other exchanges per workspace, including canceled previews. Reuse copies a request for editing.</p>
    {warning && <p role="alert">{warning}</p>}
    <details>
      <summary>Request history ({history.length})</summary>
      {complete&&history.length>0&&<button disabled={busy||pending||!!review||!!response?.draft} onClick={()=>{
        if(tools.current)tools.current.open=false;
        focus.current=undefined;display(false);setRecap('device');setSol(false);selectMemory(undefined);
      }}>Recap device history</button>}
      <button disabled={!ready || pending || busy || !history.length} onClick={() => { setResponse(undefined); setQuestion(""); forgetContext();setTurns([]);focus.current=undefined;lastAction.current='';display(false);setRecap(undefined); void store([]); }}>Clear history</button>
      {[...history].reverse().map((turn, i) => <p key={i}><b>{turn.question}</b><br/>{turn.answer}<br/>
        <button disabled={pending || busy || !!response?.draft} onClick={() => setInput(turn.question)}>Reuse</button>{' '}
        <button disabled={pending || busy} onClick={() => {forgetContext();setTurns([]);focus.current=undefined;lastAction.current='';display(false);setRecap(undefined);if(!response?.draft){setQuestion("");setResponse(undefined)} void store(history.filter((_, j) => j !== history.length - i - 1))}}>Forget</button>
      </p>)}
    </details>

      </details>
      {!question && !threadTurns.length && <div className="welcome">
        <div className="hello"><Owl/><div><strong>Gai</strong>{complete&&!input?<Across compact greeting owned={owned} visit={visit} kv={kv} active={workspace.id} data={data}/>:<p>Hey, I’m here. How’s your day going?</p>}</div></div>
        {!input&&<div className="prompts">
          {['Just listen','Plan my day','Help me get started'].map(label=><button key={label} disabled={pending||busy}
            onClick={()=>{setInput(label);editor.current?.focus({preventScroll:true})}}>{label}</button>)}
        </div>}
        {canSync && !cloud && <button className="resume" disabled={busy||pending} onClick={()=>{
          if(tools.current)tools.current.open=true;
          room.current?.querySelector('.syncChat')?.scrollIntoView({block:'center'});
        }}>Continue a saved conversation</button>}
      </div>}
      {threadTurns.map((t,i)=><div key={i}>{t.origin&&<small>{t.origin} · This session only</small>}<p className="mine">{t.question}</p><p className="theirs">{t.answer}</p></div>)}
      {question && <p className="mine">{question}</p>}
      {pending && !response && <small>Thinking…</small>}
    <div role="status" className="theirs latest">
      {response && <div>{response.draft?.entity === 'tasks' ? 'Review task' : <span style={{whiteSpace:'pre-line'}}>{response.text}</span>}
        {response.alert&&response.alert.ws===workspace.id&&complete&&<PushPilot key={response.mixed?'plan-reminder':question+sentAt.current} uid={uid} kv={kv} ws={workspace.id} name={workspace.name} draft={response.alert}
          finish={text=>setResponse(prev=>({...prev,alert:undefined,chat:true,text:(prev?.mixed?prev.text+' ':'')+text}))}/>}
        {response.mixed&&<MixedReview source={response.mixed} uid={uid} ws={workspace.id} ai={remote}
          spaces={owned.filter(w=>permitted.includes(w.id))}
          close={()=>setResponse({chat:true,text:'Dismissed. No changes.'})}
          accept={(items,text)=>{
            if(!complete||!reviewTurn(items))return false;
            setResponse({chat:true,alert:response.alert,text:(response.text||text)+' Check each workspace in Actions.'});mode(true);
            requestAnimationFrame(()=>room.current?.querySelector('.proposal')?.scrollIntoView({block:'start',behavior:'instant'}));
            return true;
          }}/>}
        {response.source&&!response.draft&&complete&&<div style={{display:'grid',gap:6}}>
          {steps(response.source.task.title).map(title=><button key={title} disabled={busy||pending||!!input} onClick={()=>{
            setSol(false);selectMemory(undefined);
            setResponse({...response,draft:{entity:'tasks',title}});
          }}>{title}</button>)}
          <button onClick={dismiss}>Dismiss steps</button>
        </div>}
        {response.draft && <>
          {response.source&&<small>Separate task · Original unchanged · Choose a due date if needed.</small>}
          <p>In {workspace.name} · <b>{response.draft.title}</b></p>
          {complete&&!response.source&&!response.reminder&&owned.length>1&&<button disabled={busy} onClick={()=>{
            const draft=response.draft!;
            const item={id:crypto.randomUUID(),day:'',time:'',minutes:'',amount:'',days:'',link:'',chosen:false,fromTalk:true};
            if(!reviewTurn([{...item,kind:draft.entity==='tasks'?'Task':'Goal',title:draft.title,destination:suggestion?.id??workspace.id}])){notify('Check Actions for duplicate drafts or a full inbox.');return}
            setResponse({text:'Ready in Actions. Check the workspace and select the draft to save.'});mode(true);
          }}>{suggestion&&suggestion.id!==workspace.id?'Review in '+suggestion.name:'Choose another workspace'}</button>}
          {response.reminder?<form style={{display:'grid',gap:8}} onSubmit={e=>{
            e.preventDefault();
            const fields=new FormData(e.currentTarget);
            void confirmDraft({title:String(fields.get('title')).trim(),due:fields.get('due')});
          }}>
            <small>One task in Today · Ghana date · No push notification or calendar event. Keep the Follow-up · prefix in Plan for recall.</small>
            <label>Follow-up title<input style={{width:'100%'}} name="title" maxLength={160-marker.length} required defaultValue={response.reminder.title}/></label>
            <label>Follow-up date<input type="date" name="due" required min={localDay()} defaultValue={response.reminder.due}/></label>
            <button disabled={busy||!complete}>Confirm follow-up</button>
          </form>:response.draft.entity === 'tasks'
            ? <TaskPreview sourceProject={response.source?(response.source.task.project_id??null):undefined} data={data} workspace={workspace.id} title={response.draft.title} submit={confirmDraft} disabled={busy} />
            : <form className="add" onSubmit={e=>{
                e.preventDefault();
                const title = String(new FormData(e.currentTarget).get('title')).trim();
                if(title) void confirmDraft({title});
              }}>
                <input name="title" aria-label="Goal title" required maxLength={160} defaultValue={response.draft.title}/>
                <button disabled={busy}>Confirm creation</button>
              </form>}{' '}
          <button disabled={busy} onClick={dismiss}>Cancel</button>
        </>}
        {!response.chat && !response.draft && !review && !recap && !paid && !response.ai && (['focus','when','day','week'].includes(followUp(question)??'')?
          <button onClick={today}>Check Today</button>:<button onClick={openTasks}>Open tasks</button>)}
        {!response.draft&&!review&&focus.current&&<button disabled={busy||pending||!!input} onClick={()=>{setInput('Break this down');editor.current?.focus()}}>Break this down</button>}
        {!response.draft&&!review&&focus.current&&<button disabled={busy||pending} onClick={()=>{
          focus.current=undefined;setResponse({text:'Suggestion cleared. Your task is unchanged.'});
        }}>Clear suggestion</button>}
        {local&&!response.chat&&!review&&!response.draft&&<button onClick={()=>choose(undefined)}>Stop using {local} preference</button>}
      </div>}
    </div>
      {cloud&&question&&!recap&&!review&&!response?.draft&&<button className="resume" disabled={busy||pending||!!input}
        onClick={()=>{setInput('Where did we leave off?');editor.current?.focus()}}>Pick up where we left off</button>}
    {recap&&complete&&!dump&&<Recap questions={(recap==='device'?history:turns).map(t=>t.question)}
      data={data} ws={workspace.id} kv={kv} open={visit} close={()=>setRecap(undefined)}/>}
    {panel&&!dump&&complete&&<Across owned={owned} visit={visit} active={workspace.id} data={data} kv={kv}/>}
    {review && <fieldset disabled={busy} className="finishTasks">
      <legend>{workspace.name} · Review completion · {review.day} Ghana</legend>
      {review.rows.map(t=><label key={t.id}>
        <input type="checkbox" checked={selected.includes(t.id)} onChange={e=>pick(e.target.checked?[...selected,t.id]:selected.filter(id=>id!==t.id))}/>
        {t.title} · {t.due??'Undated'} · {t.priority} · #{t.id.slice(-6)}
      </label>)}
      <button className="primary" disabled={!selected.length || !complete} onClick={finish}>Confirm completion ({selected.length})</button>
      <button onClick={dismiss}>Cancel</button>
    </fieldset>}
    </div>
    {!dump && (cloudNotice||cloud) && <small className="chatNotice" aria-live="polite">{cloudNotice||(keep?'History on · ':'Saving across devices · ')+workspace.name}</small>}
    <div hidden={dump} className="composer"  onMouseDown={e=>{
      if(document.activeElement===editor.current && (e.target as Element).closest('label,button')) e.preventDefault();
    }}>
      <div className="modeLine">
        {available&&complete&&<button type="button" role="switch" aria-label="AI mode" aria-checked={remote}
          onClick={toggleMode} disabled={pending||busy}>{remote?'AI on':'AI off'}</button>}
        <small>{modeError||(remote?(paid?'Paid · $3/mo cap':planning?'Private plan · Free':'Local · Free'):'Local · Free')}</small>
        {remote&&<ChatContext limit={limit} lines={lines} set={configure} disabled={pending||busy}/>}
        {remote&&!mixed&&<button type="button" disabled={pending||busy} onClick={()=>setSol(!sol)} aria-label="Sol for next AI request" aria-pressed={sol}>{sol?'Sol once':'Luna'}</button>}
      </div>
    <form style={{ display: 'flex', gap: 8 }} onSubmit={event => {
      event.preventDefault();
      void ask();
    }}>
      <textarea ref={editor} rows={1} aria-label="Message Gai" placeholder="Message Gai…" maxLength={5000}
        readOnly={pending || busy || !!response?.draft}
        style={{flex:1,minWidth:0,padding:10,boxSizing:'border-box',fontSize:16,lineHeight:'22px',minHeight:46,maxHeight:134,resize:'none',overflowY:'auto'}}
        value={input} onChange={e => setInput(e.target.value)} />
      <button style={{alignSelf:'flex-end',height:46,maxWidth:84,padding:'2px 8px',lineHeight:1.1}} disabled={pending || busy || !input.trim() || !!response?.draft}>{planning?'Plan':mixed?'Review locally':paid ? memory||sol?'Review AI':'Send to AI' : 'Ask'}</button>
      {pending && <button type="button" onClick={() => {
        forgetContext();active.current?.abort();
        active.current = undefined;
        setPending(false);
        setSol(false);
        selectMemory(undefined);
        setResponse({ text: 'Canceled. A request already sent may count toward the limit.' });
      }}>Stop</button>}
    </form>

    </div>
  </section>;
}
