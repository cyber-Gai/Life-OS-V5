import { calendarHandler } from './runtime.ts';
Deno.serve(calendarHandler(Deno.env.toObject()));
