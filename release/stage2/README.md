# Life OS V5 · existing Stage 2 upgrade

Manual release artifact for the reconciled Stage 2 database only. Application revision `ff82614`. No new project, ledger repair or replay of old migrations is required. For this baseline use this guide in place of the generic migration sequence in STAGING.md.

## Observed baseline

PostgreSQL 17.11. The migration ledger was empty. The catalog matched the original Stage 2 migrations 0001–0005, equivalent to branch 0001–0003 and 0006–0007. The system already has workspaces, memberships, tasks, audit_log, applied_ops, goals, projects, milestones, habits, habit_logs and events.

Verified 11 RLS-enabled tables, 107 columns including defaults, 62 constraints, 29 indexes, 26 policies, 24 non-internal triggers, client grants and 16 function signatures and bodies. Function comparisons normalize CRLF. The baseline check hashes catalog definitions only. No user records or credentials are included.

## First rollout after approval

1. Confirm the dedicated Life OS project against the published app configuration. Use an existing secure database session as project administrator with the default search path. Record the current frontend revision and retain the matching schema revision and preflight result. For a test-only database this is the checkpoint. If valuable records have since been added, verify a recent recoverable backup first.
2. From this directory run `sha256sum -c SHA256SUMS`. Abort on failure. The exact tested transaction digest is `7e984d624a31c9634f3d0a3e65d59f322edebf1b37b258bf513563fab61ea9df`.
3. Run `check-baseline.sql` read-only. **Stop on any error or result other than READY.** With psql already configured for the verified target, this guarded sequence performs the check and the approved upgrade. Avoid concurrent schema changes.

```sh
set -eu
sha256sum -c SHA256SUMS
result=$(psql -X -v ON_ERROR_STOP=1 -Atq -f check-baseline.sql)
if [ "$result" != READY ]; then echo 'STOP — reconcile schema first'; exit 1; fi
psql -X -v ON_ERROR_STOP=1 -f life-os-additive.sql
```

4. The single transaction includes only branch 0004_gai.sql and 0005_memory.sql after its collision and baseline guards. It adds gai_reservations, its day index, reserve_gai, gai_memory, save_gai_memory and their access controls. No existing application rows are modified. Verify both new tables have RLS, only the service role can reserve among API roles, and authenticated users can read and change only their own workspace note. The baseline check now reports STOP by design. Record the release digest privately. Do not run these files again or run a blanket migration push.
5. Keep the previous frontend available. Stage the candidate with all optional Vite and server flags off. Check existing sign-in, task visibility, creation, offline reload and reconnect with a test account. Verify isolation with a second account. Review before any main merge or Pages deployment. Enable local Agenda and owner memory independently only after acceptance.

## Recovery and provider rollout

An error before commit aborts the transaction. Roll back any open failed transaction. If the connection is interrupted, check which objects exist before taking further action. After commit, restore the previous frontend and disable feature flags if needed. Leave additive objects and queued data intact.

Later, enable one provider at a time after separate approval. Use server secrets only. Verify AI pricing, token ceilings and daily caps. Keep Gmail and Calendar OAuth projects, keys and read-only consent separate. Verify the search price ceiling against the shared spending ledger. See [ROADMAP](../../ROADMAP.md), [MAIL](../../MAIL.md) and [STAGING](../../STAGING.md). No provider is required for the initial rollout.
