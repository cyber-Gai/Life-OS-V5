import { googleHandler } from '../_shared/google.ts';
export const mailHandler = (env:Record<string,string|undefined>, send=fetch) => googleHandler('mail',env,send);
