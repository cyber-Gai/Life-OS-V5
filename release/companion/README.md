# Companion candidate

Built on fb4121a. Development only. No production changes or provider configuration.

- Account → Appearance sets System, Light or Dark for this browser. Only the display preference is shared between accounts on the same device.
- Today links to Gai. Talk keeps the message thread. Actions opens Brain dump and review. Memory opens the daily plan, memory and history tools.
- Conversation sync defaults off. After approval, enable the feature only after the SQL is verified. Select Continue & save across devices separately on each visit. This loads the current owned workspace’s single thread and appends future questions and replies, including canceled proposal text. Only text is restored. No selections, actionable commands, Brain dump queue, journal, calendar previews or history are passed to the model. A user can still type sensitive details, so stop saving before private questions.
- The newest 20 exchanges are retained. Existing local history and saved memory are independent. Leaving Gai stops saving. Erase removes server text and leaves a revision fence. Other already-open views can display their old snapshot until refreshed. Stale or interrupted saves pause sync. Reload before deciding whether to re-enter an exchange. No offline upload queue.

## Acceptance after separate approval

Verify the Life OS project and baseline, no existing gai_conversation table or change_gai_conversation function, and retain a schema checkpoint. Apply only 0009_conversation.sql as a transaction. Confirm RLS, authenticated owner-only reads, no direct writes and RPC permissions. Then set VITE_GAI_CONVERSATION=true in the Pages build alongside current flags. No Edge changes. Verify one fictional exchange from two signed-in devices and erase it. To roll back, disable the flag and restore fb4121a. Preserve saved data.

Offline checks use tests/conversation.mjs in disposable PostgreSQL and tests/companion_smoke.py against a loopback fixture build. No real user data. Gai Lab remains a future isolated synthetic-only test project with no provider setup or sharing.
