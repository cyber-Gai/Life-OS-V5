import { mailHandler } from './runtime.ts';
Deno.serve(mailHandler(Deno.env.toObject()));
