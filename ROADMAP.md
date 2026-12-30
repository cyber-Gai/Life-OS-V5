# Life OS V5 · Gai candidate

## M1 — baseline verified locally at c6c975a

- index.html loads src/main.tsx. Root copies of app files are outside this entry point. Vitest discovers tests/**/*.test.ts. Node 22, locked install, typecheck, 73 tests and fixture PWA build passed.
- Google session keys Home by user. IndexedDB partitions workspace caches and queued mutations by account. The sync engine owns retries and conflicts. The PWA caches app assets. Production builds require public Supabase settings and reject recognized secret keys. This source review does not certify live policies or credentials.
- No live database, dependency, OAuth or deployment changes. Use a separate branch because main deploys Pages.

## M2 — local assistant ready for review

Gai shows open counts and up to three task titles from the current local view. Saving is opt-in each time the tab opens. Up to 20 exchanges per workspace persist in the account database. Reuse copies one selected request into the editable input. Forget removes one saved exchange. Clear history deletes the log. Normal sign-out retains it. Clear device wipes it. Stored previews cannot execute. History is unencrypted, device-local and last writer wins across tabs. No inferred memory or automatic sharing.

### Disabled server runtime

- Review and stage only supabase/migrations/0004_gai.sql and supabase/functions/gai in a verified V5 sandbox first. The migration adds a reservation ledger, index and service-role-only RPC. No prompt content is stored there. Keep JWT checks enabled. The handler verifies the token against Supabase Auth and the RPC requires both ownership and owner membership. No model output can execute tools.
- Server secrets only: supply SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, GAI_ORIGIN (exact app origin), GAI_CHAT_URL (trusted HTTPS chat completions endpoint), GAI_MODEL (pinned), GAI_KEY. Use a text-only model that honors max_tokens for all billed output, has no flat fees and supports one completion. No automatic retries.
- Require positive integer GAI_INPUT_BYTES (system plus user UTF-8, at most 4096), GAI_OUTPUT_TOKENS (at most 512), GAI_CONTEXT_TOKENS (full model context), GAI_INPUT_NANOS and GAI_OUTPUT_NANOS (maximum USD billionths per token, rounded up). Each call reserves full context at input rate plus capped output at output rate rounded up to microdollars. Validate pricing and context against the pinned provider before enabling. Incorrect assumptions can understate actual invoices. Configure provider-side limits too.
- GAI_DAILY_CALLS per user, GAI_USER_MICROS and GAI_GLOBAL_MICROS per UTC day are checked under one database lock. Duplicate request IDs per user are blocked across days. Timeouts and cancellations keep reservations. No refunds. Missing configuration disables generation. Set GAI_ENABLED=true on the server and VITE_GAI_ENABLED=true at build time only after approval. Each AI message requires a separate opt-in. Never put secrets in VITE variables.

## M3 — title-only creation ready for review

Only task and goal drafts can be confirmed through the existing create action. Dates and project names remain literal title text. Workspace switches discard drafts. No edits, deletes or external actions.

Local gates passed with 90 tests and a Chromium fixture smoke test. To reproduce with Node 22, Python Playwright and Chromium:

    npm ci
    VITE_SUPABASE_URL=https://fixture.invalid VITE_SUPABASE_ANON_KEY=fixture npm run verify
    python -m http.server 4174 --bind 127.0.0.1 --directory dist

In another terminal run `python tests/gai_smoke.py`. Set CHROMIUM for a custom browser path. The test intercepts backend requests, checks cancel, workspace isolation, confirmation, Tasks visibility, history reload and clear.

For the second browser check build with VITE_GAI_ENABLED=true and run the same script with TEST_AI=true. The fake endpoint verifies the one-message payload and draft cancellation.

Future connectors require separate incremental Google consent for Gmail read-only and Calendar events read-only, encrypted server-side tokens, revocation and a user-selected record scope. Require separate write consent and preview before any send or event change. Web search needs its own server credential, cost cap and explicit query review. Treat retrieved text as untrusted. None are enabled.

Release gates still open: Edge runtime and gateway compatibility, concurrent multi-connection reservation tests (PGlite is single-session), verified pricing, dedicated staging OAuth, two-account isolation, successful sync after reconnect, installed PWA upgrade and release approval. No live AI or Supabase verification.
