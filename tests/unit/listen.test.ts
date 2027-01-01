import {it,expect} from 'vitest';
import {listen} from '../../src/lib/listen';
it('keeps topic, not private wording, and expires after ten minutes',()=>{
 const cue=listen('I feel tired after private fixture',undefined,10)?.cue;
 expect(JSON.stringify(cue)).not.toContain('private');
 expect(listen('Any advice?',cue,20)?.text).toContain('energy');
 expect(listen('Any advice?',cue,600010)?.text).not.toContain('energy');
});
it('honors listening and switches to advice on request',()=>{
 const first=listen('I had a rough day');
 const next=listen('Just listen',first?.cue);
 expect(next?.cue?.mode).toBe('listen');
 expect(listen('I got stuck',next?.cue)?.cue?.mode).toBe('listen');
 const idea=listen('An idea',next?.cue);
 expect(idea?.text).toContain('consequence');
 expect(listen('Like what?',idea?.cue)?.text).toContain('one thing');
});
it('limits follow ups and leaves tasks and unrelated questions alone',()=>{
 let cue=listen("I can't decide")?.cue;
 for(let n=0;n<4;n++)cue=listen('Any advice?',cue)?.cue;
 expect(listen('Like what?',cue)).toBeUndefined();
 expect(listen('Create goal Read')).toBeUndefined();
 expect(listen('How many messages arrived?')).toBeUndefined();
});
it.each(['Remember I like tea','Forget that','Send an email','Pay a bill','Delete my tasks'])('never produces a draft for %s',s=>{
 const response=listen(s);
 expect(response?.chat).toBe(true);
 expect(response?.cue).toBeUndefined();
 expect(response).not.toHaveProperty('draft');
});
