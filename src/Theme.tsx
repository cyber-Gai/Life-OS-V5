import {useState} from 'react';
import './theme.css';

const options=['System','Light','Dark'];
const media=matchMedia('(prefers-color-scheme: dark)');
let choice='System';
try {
  const saved=localStorage.getItem('life:appearance');
  if(saved && options.includes(saved)) choice=saved;
} catch { /* Session only */ }
function apply(){
  const dark=choice==='Dark'||(choice==='System'&&media.matches);
  document.documentElement.dataset.theme=dark?'dark':'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content',dark?'#101d1c':'#f6f6ef');
}
apply();
media.addEventListener('change',apply);

export function Theme(){
  const [value,set]=useState(choice);
  const [temporary,warn]=useState(false);
  return <label className="appearance">Appearance
    <select value={value} onChange={e=>{
      choice=e.target.value;set(choice);apply();
      try{localStorage.setItem('life:appearance',choice);warn(false)}catch{warn(true)}
    }}>{options.map(o=><option key={o}>{o}</option>)}</select>
    {temporary && <small>This session only</small>}
  </label>;
}
