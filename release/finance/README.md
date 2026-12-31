# Money · review candidate

Based on Life OS V5 at `79258c8`. The Money header button appears only in personal workspaces when built with `VITE_FINANCE=true`. Default off. No provider, payment, bank or import integration. No finance content goes to Gai, Today, device exports or the offline mutation queue.

## Approval and rollout

1. Obtain explicit approval for the dedicated Life OS database addition and Pages release. Recheck the target project and main revision before proceeding. From this directory run `sha256sum -c SHA256SUMS`.
2. On Life OS only, run `preflight.sql` as a read-only catalog check. The reviewed baseline has 13 public tables with RLS, including workspaces, memberships, events, habits and the two Gai tables. Stop on drift affecting dependencies, any result other than READY or any existing finance objects. Retain the current schema definitions and Pages revision.
3. Apply only `0008_personal_finance.sql` once as a single transaction through the project administrator. It creates an empty RLS journal, indexes and two owner-checked RPCs. Do not replay old migrations. Verify RLS, no direct client table privileges and authenticated-only client EXECUTE. The preflight should now return STOP.
4. Recheck the tested tree against main. For the approved build, explicitly pass `VITE_FINANCE: 'true'` to the Pages workflow build step in a reviewed activation change. Repository variables alone do not reach Vite. Keep all other flags unchanged. Verify deployment, asset hashes in the service worker, sign-in, and the owner's empty Money screen. Only the owner should add actual records.
5. Roll back the frontend by redeploying the previous tree without the flag. To stop even older clients, apply `pause.sql` only with approval. This revokes the two authenticated RPC grants and retains all rows. Restore with the final GRANT from the migration after review.

## Semantics and limits

- GHS only. Integer pesewas travel as strings. Opening amounts and signed corrections affect balances only. Accounts may go negative. One transfer credits and debits in the same snapshot and never counts as income or spending. Weekly review starts Monday in Ghana. Category names are user-created, with uncategorized entries allowed.
- Journal entries are append-only through the app. Void a transaction or adjustment with a reason, then record its replacement. This restates the original period. Correct an opening amount with a signed adjustment. Names are fixed in this version. Account or workspace deletion by administrators cascades to the corresponding records.
- Online only. Refresh for other-device changes. The server returns the entire personal journal and computed balances in one snapshot, intended for modest manual use. Reassess pagination before high volume. The browser retains only a pending operation UUID in tab storage, scoped to the user and workspace. Retry with the same operation key. After a lost tab, check the journal before entering anything again. Independently submitted identical transactions are distinct.
- A new tab or different device does not share the retry key. Account and category names must be unique within their type. No budgets, automatic posting or historical import.

## Reproduce without live data

From the repo root on the pinned Node version run `npm ci`, `npm run typecheck` and `npm test -- tests/unit/finance.test.ts tests/db/isolation.test.ts`. Build with `VITE_FINANCE=true VITE_SUPABASE_URL=https://fixture.invalid VITE_SUPABASE_ANON_KEY=fixture npm run build`. Serve dist on loopback port 4174. With Python Playwright and Chromium installed run `python tests/finance_smoke.py`. The test routes the built app's finance requests to disposable PGlite and drops the first committed response. It never contacts a live database. Set CHROMIUM to override the executable and PREVIEW_DIR for rendered PNGs.
