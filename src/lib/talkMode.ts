export function enabled(key:string){
  try{return localStorage.getItem(key)==='on'}catch{return false}
}
// These requests need local tools or clarification, never automatic model routing.
export function privateTopic(text:string){
  return /\b(?:my|our) (?:tasks?|workspaces?|projects?|goals?|milestones?|appointments?|schedule|contacts?|notes?|messages?|accounts?|inbox|events?|deadlines?|habits?|reminders?)\b|\b(?:calendar|gmail|email|finances?|momo|bank|wallet|transaction|receipt|password|passcode|otp|pin|secret|memory|remember|forget|api key)\b|@|sk-[a-z0-9]/i.test(text);
}
