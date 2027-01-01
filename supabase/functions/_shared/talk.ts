// Only ordinary conversational text. Never synthesize history from app data.
export type Line={role:'user'|'assistant';content:string};
export const connection=(s:string)=>/^(?:my )?google calendar is (?:now )?(?:connected|linked|disconnected)[.!]?$/i.test(s.trim());
export function restricted(s:string){
  if(connection(s))return false;
  return /[\x00-\x1f@₵$£€\u202a-\u202e\u2066-\u2069]|https?:|sk-|(?:\d[ -]*){6}|[\w-]{28,}|\b(?:GHS|cedis?|dollars?|euros?|payroll|paycheck|bought|earned|owe[ds]?|paid|refund|deposits?|withdrawals?|savings|purchases?|account number|routing number|passphrase|recovery code|token|medical records?|social security|personal details|SMS|income|expenses?|payments?|salary|invoices?|bank|momo|wallet|balances?|paid|spent|transaction\w*|receipts?|finances?|credit card|debit|CVV|cash|debt|loans?|transfer|gmail|e-?mail|inbox|calendar|appointments?|meeting|credentials?|passcode|pin|password|access token|bearer|otp|secret|private key|api[ _-]?key|medical|diagnosis|patient|passport|address|phone number|confidential)\b/i.test(s);
}
export function safeLine(s:string){
  return !!s.trim()&&!restricted(s)&&!/(?:\b(?:budget|money|costs?|prices?|bills?|rent|fees?|funds?|sales|revenue|health|medication|client|customer|colleague|coworker|friend|tasks?|projects?|goals?|workspace|memory|schedules?|messages?|records?|events?|reminders?|contacts?|private|personal data|notes?|milestones?|habits?|third party)\b|\b(?:his|her|their|someone else['’]s)\s|\w['’]s\s+(?:health|file|record|number|details))/i.test(s);
}
export function validLines(lines:unknown):lines is Line[]{
  return Array.isArray(lines)&&lines.length>=2&&lines.length<=6&&lines.length%2===0&&
    lines.every((v,i)=>v&&Object.keys(v).sort().join(',')==='content,role'&&v.role===(i%2?'assistant':'user')&&
      typeof v.content==='string'&&safeLine(v.content))&&new TextEncoder().encode(JSON.stringify(lines)).length<=2300;
}
