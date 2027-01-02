# Life OS V5 · Companion roadmap

1. **Continuity.** Talk → Memory → Keep my chat history on. Default off. Verify owner and workspace isolation, explicit per-browser opt-in, reload, conflict handling, opt-out, erase and no automatic model context. Keep selected memory separate.
2. **Awareness.** Verify freshness and calendar coverage before suggesting priorities. Unknown time stays unknown. Today and Talk check up to 12 opted-in owned workspaces. Secondary reads are session-only, skip pending edits and become stale after 15 minutes. Reopen to refresh. Google comparisons require an explicit Personal preview. A longer connection would need separate consent for offline Google access, an encrypted owner-bound refresh token with revocation and deletion, and explicit approval before any background reads.
3. **Intelligence.** Check mixed spoken plans against fictional benchmarks. Require review for every change. Optional WebLLM study only. Check WebGPU, available memory, browser support and storage on HP Envy Intel Core 7 and iPhone XR before offering any download. V4 estimates for Qwen2.5 were ~950 MB for 0.5B and ~1.6 GB for 1.5B. Offer the smaller option only after compatibility testing and opt-in. Never silently fall back to cloud.
4. **Proactivity.** Test deduplication, quiet hours, cancellation and explicit consent before recurring reminders or habit nudges.
5. **Connected tools.** Require separate approval of each provider, scope, data flow and cost.

### History boundaries

Only future eligible exchanges save. The server retains at most 20 per owner and workspace, with 200 characters per question and 8,192 per answer. No backfill. Session-only listening, follow-ups and private memory flows remain separate. AI context uses its own live-session controls. Reload saved chat to see another device’s updates. Revision conflicts pause saving without replay.

The setting survives ordinary sign-out for the same account on this browser. Sign out and clear device removes local preferences. Switching off stops saving here. Erase clears server text for the workspace and switches off on this browser. Other devices have independent switches and may still show their current screen. Separate device history and saved memory have separate deletion controls.

## Historical release notes

## Brain dump review candidate

After approval publish the reviewed frontend through Pages with existing Money, Agenda and memory flags unchanged and external providers off. No migration or function deployment required. Check fresh and returning sessions, five mobile destinations, cancel and confirm in an isolated workspace, and Personal-only Money. Roll back the frontend to b435f1b if needed. Run tests/inbox_smoke.py against the fixture build before release.

Type or dictate one labeled line per item, such as “Task: Pack tomorrow” or “Event: Walk tomorrow 08:00”. Review up to 20 at once. The default applies to new lines. Change individual destinations explicitly, clearing only that item’s links and selection. Confirm one owned workspace at a time. Each result describes local queue status. Check sync in that workspace before retrying. Move individual drafts to the destination inbox to edit links or review Money in Personal. Regular creations enter the existing sync queue individually. Money drafts require separate account selection and posting confirmation. Ideas, thoughts and unresolved items remain in the session inbox. Reload or sign-out clears unsubmitted drafts. Workspace context uses cached counts only, with per-device exclusions. Desktop navigation stays unchanged.


## M1 — baseline verified locally at c6c975a

- index.html loads src/main.tsx. Root copies of app files are outside this entry point. Vitest discovers tests/**/*.test.ts. Node 22, locked install, typecheck, 73 tests and fixture PWA build passed.
- Google session keys Home by user. IndexedDB partitions workspace caches and queued mutations by account. The sync engine owns retries and conflicts. The PWA caches app assets. Production builds require public Supabase settings and reject recognized secret keys. This source review does not certify live policies or credentials.
- No live database, dependency, OAuth or deployment changes. Use a separate branch because main deploys Pages.

## M2 — local assistant ready for review

Gai shows open counts and up to three task titles from the current local view. Saving is opt-in each time the tab opens. Up to 20 exchanges per workspace persist in the account database. Reuse copies one selected request into the editable input. Forget removes one saved exchange. Clear history deletes the log. Normal sign-out retains it. Clear device wipes it. Stored previews cannot execute. History is unencrypted, device-local and last writer wins across tabs. No inferred memory or automatic sharing.

### Disabled server runtime

- Life OS already has the reservation ledger and service-only RPC. Do not replay SQL. Keep JWT checks enabled. Supabase Auth verifies identity and the RPC checks ownership and owner membership. No model output can execute tools.
- Server only after separate approval and price review. Set SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, GAI_ORIGIN (exact app origin), GAI_PROVIDER=openai-responses and GAI_KEY. The [Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create) uses store=false, default service tier and max_output_tokens without a reasoning override. [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) defaults to $0.10/$0.50 per million input/output tokens. Explicit per-request [GPT-6.2 Sol](https://developers.openai.com/api/docs/models/gpt-6.2-sol) uses $2/$10 and rejects reasoning effort none.
- Set positive integer GAI_INPUT_BYTES (system and message up to 4096 UTF-8 bytes) and GAI_OUTPUT_TOKENS (up to 512). Reserve 8192 input tokens including overhead and full output at standard rates. Both Gai and search clamp the shared ledger to 96,774 microdollars/day, at most $2.999994 per UTC calendar month. No carryover. Before activation verify current rates, billed token bounds and provider limits, disable auto-recharge and deploy both guards together. Application reservations exclude taxes and unrelated API usage.
- GAI_DAILY_CALLS per user, GAI_USER_MICROS and GAI_GLOBAL_MICROS per UTC day are checked under one database lock. Duplicate request IDs per user are blocked across days. Timeouts and cancellations keep reservations. No refunds. Missing configuration disables generation. Set GAI_ENABLED=true on the server and VITE_GAI_ENABLED=true at build time only after approval. Each AI message requires a separate opt-in. Never put secrets in VITE variables.

## M3 — task scheduling and daily planning ready for review

In Ask Gai, task and goal drafts can be confirmed through the existing create action. Task previews recognize trailing today, tomorrow or YYYY-MM-DD in Ghana time. Review the editable title, date, priority and active project with parent goal before confirming. V5 links tasks to goals via projects. Daily plan uses the current device view including pending changes. It shows all overdue and today items, filling up to three slots with later tasks. Priority breaks ties within groups. When Agenda is enabled, timed commitments and overlap warnings appear above tasks. Workspace switches discard drafts. No edits, deletes or external actions.

## M4 — explicit workspace memory

The live Life OS schema already includes the reviewed memory RPC and owner-only policy. Do not replay SQL. Production enables the memory editor by default. Set VITE_GAI_MEMORY=false on incompatible backends, or true in development for a prepared backend. Open Saved memory to load a note. Only standalone morning, afternoon or evening preferences affect local planning, and only when checked. Free slots use the device view of local calendar events, including repeats, in half-hour steps between 08:00 and 21:00. Nothing is booked. Other note text is reference only. A workspace owner can maintain one note of up to 300 characters. Server-side version checks reject stale edits. Delete clears text and keeps a revision fence. Offline or reconnect drops unsaved drafts and selection. Refresh to see other devices' changes. No offline note writes. Sharing requires explicit selection per AI request. The server reads only the chosen revision as the authenticated caller and accounts for the note in the input cap. Local history may retain model replies until cleared.

## Today, calendar and habits

The stage 2 input shares migrations 0001 through 0003 with main. This branch keeps Gai reservations at 0004 and memory at 0005. In a fresh staging database apply this branch’s migrations 0001 through 0007 in order. For a verified 0003 baseline, stage only 0004 through 0007. If the other 0004 or 0005 already ran, stop and reconcile the migration ledger and schema before applying anything. Never apply both numberings.

- 0006_integrity_idempotency checks existing task and milestone links before tightening constraints. Resolve reported inconsistencies explicitly. Project changes now detach old milestones. Identical creates can retry, divergent ones conflict. Web Locks serialize outbox order across supported tabs.
- 0007_habits_calendar adds workspace-scoped habits, daily logs and events plus typed retry comparison. Life OS already has the compatible stage 2 schema. Do not replay these migrations. Production builds include Today by default. Set VITE_AGENDA=false for backends without stage 2, or VITE_AGENDA=true to preview in development. No external connector is required.
- Agenda supports daily, weekday and weekend habits, streaks, one-off and repeating timed events, daily overlap warnings and local JSON export of the selected workspace. Export includes device-visible pending work and excludes Gai notes, history and credentials. It is an unencrypted snapshot, not an import or recovery mechanism. Repeats created here continue until the series is removed. No Google Calendar connection.

Local gates passed with 239 tests and a Chromium fixture smoke test. To reproduce with Node 22, Python Playwright and Chromium:

    npm ci
    VITE_SUPABASE_URL=https://fixture.invalid VITE_SUPABASE_ANON_KEY=fixture npm run verify
    python -m http.server 4174 --bind 127.0.0.1 --directory dist

In another terminal run `python tests/gai_smoke.py`. Set CHROMIUM for a custom browser path. The test intercepts backend requests, checks cancel, workspace isolation, confirmation, Tasks visibility, history reload and clear.

Run TEST_MEMORY=true TEST_AGENDA=true python tests/gai_smoke.py for the local planner and note conflict checks. Run tests/today_smoke.py and tests/design_smoke.py on the fixture production build. Use TEST_AGENDA=true with tests/gai_smoke.py for recurring events, overlap, logs and export. For the second browser check build with VITE_GAI_ENABLED=true VITE_GAI_MEMORY=true VITE_AGENDA=true and run the same script with TEST_AI=true TEST_MEMORY=true TEST_AGENDA=true. The fake endpoint verifies the one-message payload and draft cancellation.

## Read-only Gmail candidate

See [MAIL.md](MAIL.md) for the separate consent flow, setup, temporary session limits and mocked tests. Gmail is off by default. No stored mailbox data or automatic model sharing.

## Google Calendar and web search candidates

Calendar offers an explicit day preview of the primary calendar via [Google MCP](CALENDAR.md) from Gai or Agenda. Search uses a separate visible query and the existing budget ledger. Both default off and have only been tested with simulated providers. See [the staging checklist](STAGING.md) for settings, acceptance and rollback.

Separate local PostgreSQL 19 beta test using 20 pooled connections and migration 0004 with fixture ownership tables: ten identical requests reserved once. Twenty unique simultaneous requests then consumed only the four remaining slots.

Release gates still open: Edge runtime and gateway compatibility, verified pricing, dedicated staging OAuth, two-account isolation, successful sync after reconnect, installed PWA upgrade and release approval. No live AI or Supabase verification.
