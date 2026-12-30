import { searchHandler } from './runtime.ts';
Deno.serve(searchHandler(Deno.env.toObject()));
