# Private thoughts and ideas

Apply only 0010_private_thoughts.sql to Life OS in one transaction. Check the table and trigger function are absent first. Workspaces and memberships must have authenticated read access protected by RLS. Verify the owner policy, authenticated column grants and absence of anonymous and service-role privileges before publishing the frontend. The file creates new objects only. To roll back the UI restore 0caf7eb and preserve the private table.

Run node tests/thoughts.mjs for isolated PostgreSQL checks. The inbox browser test uses synthetic sessions only. Save one draft at a time while online. Unsaved drafts remain temporary. Life → Thoughts & Ideas loads the selected workspace on demand. Reload entries for edits from another device. Stale or unconfirmed changes require a fresh read. No automatic transfer to AI, chat history or exports.
