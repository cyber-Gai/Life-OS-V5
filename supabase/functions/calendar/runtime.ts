import { googleHandler } from '../_shared/google.ts';
export const calendarHandler = (env:Record<string,string|undefined>, send=fetch) => googleHandler('calendar',env,send);
