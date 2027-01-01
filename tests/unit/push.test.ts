import {expect,it,vi} from 'vitest';
import {alarm,allowed,deliver} from '../../supabase/functions/push/policy';
it('accepts only bounded Ghana minutes and explicit test',()=>{
 const now=Date.parse('2027-01-01T00:00Z');
 expect(alarm('2027-01-01T08:00',now)?.due).toBe('2027-01-01T08:00:00.000Z');
 for(const t of ['2027-02-30T08:00','2026-12-31T23:59','draft','2027-12-01T10:00'])expect(alarm(t,now)).toBeUndefined();
});
it('sends no payload and refuses redirects or alternate hosts',async()=>{
 const url='https://web.push.apple.com/'+'x'.repeat(60);
 for(const bad of ['http://localhost',url+'/../',url.replace('.com','.com.evil.invalid'),url+'?x',url+'#x'])expect(allowed(bad)).toBe(false);
 const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign']);
 const key=await crypto.subtle.exportKey('jwk',pair.privateKey);
 const fake=vi.fn(async()=>new Response(''));
 expect(await deliver(url,key,'mailto:test@example.invalid',fake)).toBe(true);
 expect(fake).toHaveBeenCalledWith(url,expect.objectContaining({redirect:'error',body:new Uint8Array()}));
});
import {authorizedTick} from '../../supabase/functions/push/policy';
import {createHmac} from 'node:crypto';
it('accepts only a fresh signed tick',async()=>{
 const key='fixture'.repeat(7), t=1800000000;
 const h=t+'.'+createHmac('sha256',key).update('lifeos-push:'+t).digest('hex');
 expect(await authorizedTick(h,key,t*1000)).toBe(true);
 expect(await authorizedTick(h,key,t*1000+46000)).toBe(false);
 expect(await authorizedTick(key,key,t*1000)).toBe(false);
});
