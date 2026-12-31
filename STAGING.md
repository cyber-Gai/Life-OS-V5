# First staging acceptance

Keep main unchanged until an explicit release decision. Nothing in this checklist has been applied to a live project. Google and search transport tests use synthetic responses.

## 1. Baseline and recovery

- [ ] Record the candidate commit, previous app build, Supabase project ID, callback URLs and build flags. Confirm a dedicated non-production Life OS project, synthetic records, two separate test users and a tested backup/restore path.
- [ ] Reconcile the migration ledger against ROADMAP.md. Apply the branch's 0001–0007 in order only where missing and compatible. Stop on conflicting 0004/0005 meanings or failed 0006 integrity checks. Calendar and web search add no migrations.
- [ ] Run Node 22 npm ci and npm run verify with the fixture values in ROADMAP.md. Run tests/gai_smoke.py on loopback with features disabled, then with the full fixture configuration below. Verify no privileged secrets in dist. Confirm sign-in, offline edits, reconnection, duplicate handling, ownership, conflicts and account switching in staging.
- [ ] Stage Edge Functions with JWT checks enabled. Include the shared google.ts module with both Google functions. Restrict CORS to the exact staging origin. Verify the gateway preserves Origin, bearer tokens and body lengths. Disable request-body, credential and callback-query logging. Configure rate limits. Start with all connectors disabled.

## 2. Google Calendar

- [ ] Follow [Calendar setup and acceptance](CALENDAR.md). Verify Personal-only preview and disconnect.

## 3. Explicit web search

- [ ] Verify the [Brave Search API contract](https://api-dashboard.search.brave.com/app/documentation/web-search/get-started), permitted terms and maximum charge for one web search. The adapter accepts only a visible typed query of up to 160 characters. It requests five web results with strict safe search. Only titles, snippets and HTTPS links are returned. Link destinations are untrusted and open only on user action. No scraping or automatic model transmission.
- [ ] On the search function only, provide SEARCH_ORIGIN, SEARCH_KEY, SEARCH_CALL_MICROS (positive integer upper bound in USD millionths per request), SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY. Use the same GAI_DAILY_CALLS, GAI_USER_MICROS and GAI_GLOBAL_MICROS as the Gai function. Verify pricing and provider-side caps first. Both services charge the same 0004 ledger before provider calls. Duplicate IDs, missing configuration and unavailable reservations fail closed. Timeouts and canceled requests retain reservations. Incorrect pricing can understate actual spend.
- [ ] Keep SEARCH_ENABLED and VITE_SEARCH_ENABLED off until separately approved. Test owner denial, zero budgets, retries, cancellations, hostile markup, cap exhaustion and exact provider payload using fixtures first. A live provider test requires separate spending approval.

## 4. Acceptance and rollback

- [ ] Check telemetry contains no mailbox content, event names, search terms, tokens or memory. Verify no connector content enters prompts, IndexedDB, logs or JSON export. Update the PWA from the previous build. Confirm no cross-account or workspace leakage after reconnect.
- [ ] For rollback disable the server flags first, revoke test grants, disable frontend flags, restore the prior app build and verify old queued writes. Retain compatible schema. Avoid destructive rollback or clearing unsynced devices. Record test results and obtain release approval before any main merge.

For the full offline browser check use VITE_AGENDA, VITE_GAI_ENABLED, VITE_GAI_MEMORY, VITE_MAIL_ENABLED, VITE_CALENDAR_ENABLED and VITE_SEARCH_ENABLED set to true with fixture Supabase settings. Run the smoke script with TEST_AGENDA, TEST_AI, TEST_MEMORY, TEST_MAIL, TEST_CALENDAR and TEST_SEARCH set to true. Chromium intercepts provider requests, including consent popups.
