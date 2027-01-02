import {useState} from 'react';
import {compare} from './lib/research';
import type {Item} from './lib/inbox';
import {isDay,planningStart} from './lib/dates';

export function Research({name,review}:{name:string;review:(items:Item[])=>boolean}){
 const [question,ask]=useState('');
 const [rows,change]=useState([{url:'',excerpt:''}]);
 const [brief,show]=useState('');
 const [mail,edit]=useState('');
 const [to,address]=useState('');
 const [title,label]=useState('');
 const [day,date]=useState('');
 const [time,hour]=useState('');
 const [minutes,length]=useState('');
 const [status,say]=useState('');
 const result=compare(question,rows);
 const start=isDay(day)&&/^([01]\d|2[0-3]):[0-5]\d$/.test(time)?planningStart(day,time):null;
 const valid=title.trim()&&start&&+start>Date.now()&&/^\d{1,3}$/.test(minutes)&&+minutes>0;
 const field={width:'100%',minWidth:0};
 return <details className="tools" style={{overflowWrap:'anywhere'}}>
  <summary>Research & drafts · {name}</summary>
  <small>Local only. Leaving Gai or switching workspaces clears this panel. No AI or live web search. Use public sources only.</small>
  <label>Research question<input style={field} maxLength={140} value={question} onChange={e=>{ask(e.target.value);show('')}}/></label>
  {rows.map((row,i)=><div key={i}>
   <label>Source {i+1} URL<input style={field} type="url" maxLength={500} placeholder="https://…" value={row.url} onChange={e=>{change(rows.map((r,j)=>j===i?{...r,url:e.target.value.trim()}:r));show('')}}/></label>
   <label>Excerpt {i+1}<textarea style={field} maxLength={4000} value={row.excerpt} onChange={e=>{change(rows.map((r,j)=>j===i?{...r,excerpt:e.target.value}:r));show('')}}/></label>
  </div>)}
  {rows.length<3&&<button onClick={()=>change([...rows,{url:'',excerpt:''}])}>Add source</button>}
  <button disabled={!result} onClick={()=>result&&show(question.trim()+'\n\n'+result.entries.map((s,i)=>'['+(i+1)+'] '+(s.hits.length?'“'+s.line+'”':'No matching terms')+'\n'+s.address).join('\n\n')+'\n\n'+(result.missing.length?'Check separately · '+result.missing.join(', '):'Check the quotes against the originals.'))}>Compare excerpts</button>
  <p>Use distinct HTTPS addresses without query strings or fragments. Gai picks the sentence with the most matching terms. Links and claims are unverified.</p>
  {brief&&<><p style={{whiteSpace:'pre-wrap'}}>{brief}</p>
    <button onClick={()=>{if(!mail||confirm('Replace your email draft?'))edit('Subject: '+question.trim()+'\n\nCould you help verify these references?\n\n'+brief)}}>Prepare verification email</button></>}
  <details open={!!mail||undefined}><summary>Email preview · sending unavailable</summary>
   <label>Recipient<input style={field} autoComplete="off" value={to} onChange={e=>address(e.target.value)}/></label>
   <label>Draft message<textarea style={field} rows={6} value={mail} onChange={e=>edit(e.target.value)}/></label>
   <small>Copy manually after checking the recipient and sources. Drafts stay separate from later edits.</small>
  </details>
  <details><summary>Schedule a follow-up · LifeOS only</summary>
   <p>Google Calendar is read-only. No invitations or Google changes.</p>
   <label>Follow-up title<input style={field} maxLength={120} value={title} onChange={e=>label(e.target.value)}/></label>
   <label>Follow-up day<input style={field} type="date" value={day} onChange={e=>date(e.target.value)}/></label>
   <label>Start in Ghana<input style={field} type="time" value={time} onChange={e=>hour(e.target.value)}/></label>
   <label>Duration in minutes<input style={field} inputMode="numeric" value={minutes} onChange={e=>length(e.target.value)}/></label>
   <button disabled={!valid} onClick={()=>{
    if(!valid||!start||+start<=Date.now())return say('Choose a future time.');
    say(review([{kind:'Event',id:crypto.randomUUID(),day,time,minutes,title:title.trim(),amount:'',link:'',days:'',chosen:false,fromTalk:true}])?'Unselected event below. Review before saving.':'Check existing drafts and inbox space.');
   }}>Preview event in Actions</button><p role="status">{status}</p>
  </details>
  <button onClick={()=>{ask('');change([{url:'',excerpt:''}]);show('');edit('');address('');label('');date('');hour('');length('');say('')}}>Clear panel only</button>
 </details>
}
