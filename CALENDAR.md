# Personal Calendar preview

Fixture-tested candidate. Google eligibility, real consent and the live MCP response still require owner acceptance. Keep both switches off until rollout approval.

## Owner setup after approval

1. Sign in with the same confirmed Google email used for Life OS. Follow [Set up personal mode](https://developers.google.com/workspace/calendar/api/guides/configure-mcp-server) in a dedicated project. Check [eligibility](https://support.google.com/cloud/answer/15544987). Only the creator can use it. Existing Internal or External apps cannot switch. Stop if Personal mode is unavailable. Keep Gmail and Supabase sign-in separate.
2. Review and personally accept Google's terms and API Services User Data Policy. Confirm Calendar API and Calendar MCP (calendarmcp.googleapis.com) are enabled. Use [Standard Tier](https://developers.google.com/workspace/calendar/api/guides/quotas) only. Stop if billing or an upgrade is required.
3. In Google Auth Platform → Clients, create or inspect the dedicated Web application client. Check “Use this client for an AI-powered agent”. Register exactly `https://cyber-gai.github.io/Life-OS-V5/calendar-return.html` as an authorized redirect URI.
4. Allow only `https://www.googleapis.com/auth/calendar.events.readonly` and `https://www.googleapis.com/auth/userinfo.email`. Google grants read access across calendars. Life OS checks the verified email and fixes [list_events](https://developers.google.com/workspace/calendar/api/v3/reference/mcp/tools_list/list_events) to primary by omitting calendarId. No calendar discovery, shared calendar selection, writes or refresh tokens.
5. Enter values directly in Life OS (ypagwdopiehvdnitkfev) → Edge Functions → Secrets. Never put credentials in chat, source or frontend variables.

| Name | Value |
| --- | --- |
| CALENDAR_ENABLED | false |
| CALENDAR_ORIGIN | https://cyber-gai.github.io |
| CALENDAR_REDIRECT | https://cyber-gai.github.io/Life-OS-V5/calendar-return.html |
| CALENDAR_CLIENT_ID | Dedicated Web client ID |
| CALENDAR_CLIENT_SECRET | Its private client secret |
| CALENDAR_KEY | Independent 32 random bytes in standard Base64, generated locally with `openssl rand -base64 32` |

## Release and acceptance

- Keep LIFE_OWNER_ID and Supabase defaults unchanged. From the reviewed checkout run `supabase functions deploy calendar --project-ref ypagwdopiehvdnitkfev` only with JWT verification, including runtime.ts and shared google.ts and primary.ts. Check `curl -i -X OPTIONS -H "Origin: https://cyber-gai.github.io" https://ypagwdopiehvdnitkfev.supabase.co/functions/v1/calendar` returns 403 while disabled. After enabling require 200 and unauthenticated POST denial before publishing. No SQL.
- After approval set CALENDAR_ENABLED=true and fast-forward main to this tested candidate. Its Pages workflow sets VITE_CALENDAR_ENABLED=true alongside existing AI and Money settings. Keep Gmail and search off. Check the callback assets and sign-in.
- In Personal → Today or Gai connect Calendar, check the two permissions and approve only with the matching account. Explicitly preview one known Ghana day. Compare times and all-day dates with Google. Confirm other workspaces cannot preview. Disconnect before leaving and confirm the preview clears. The 15-minute app limit does not revoke the Google grant. Check [Google connections](https://myaccount.google.com/connections) to remove residual access.
- Each preview uses the v1self MCP handshake and one read of up to 25 regular, out-of-office or focus events. The function discards extra fields. No model sharing or automatic copying. An empty preview cannot establish free time or shift availability.
- To stop, disconnect, disable CALENDAR_ENABLED, remove the frontend flag and restore 9a74ff5 if needed. Keep existing records intact.

## Offline regression

With synthetic fixtures in America/Los_Angeles at 00:15 UTC on January 4, 2027, verify Brain Dump previews 08:00 Ghana and saves 08:00Z. Check Calendar for the same time, an all-day event with exclusive end and a crossing of Ghana midnight. See tests/inbox_smoke.py and tests/gai_smoke.py.
