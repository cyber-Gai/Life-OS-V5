# Today briefing

Frontend only from ed3089f. Keep production flags unchanged. Use Gai → Workspace context to exclude this workspace on this device. Only the active owned workspace contributes. Offline rows may be stale. Untimed habits are reminders only. Schedule overlaps are local and never establish availability.

The Ghana planning files match de4abd9. When Calendar is ready merge that branch and resolve the verified src/Agenda.tsx conflict by keeping the briefing version (it already includes the Calendar branch timezone changes), retain the Agenda context prop and Personal Calendar gate, then rerun both smoke suites. No Google setup for this release.

## iPhone locked-screen proof

1. In Shortcuts create a temporary [Message automation](https://support.apple.com/guide/shortcuts/communication-triggers-apdd711f9dff/ios) restricted to a trusted test contact and a unique synthetic phrase. Never select MobileMoney for this experiment.
2. If offered choose Run Immediately. Inspect whether Shortcut Input offers message content. Compare it locally with the entire expected synthetic text including an extra test suffix outside the trigger phrase. Use a fixed vibration only on exact match. No previews, clipboard, files, network, forwarding or journal actions.
3. Test once unlocked, then locked with the same harmless text. Change only the suffix as a negative control. Record only pass, blocked or inconclusive. A trigger alone proves nothing about body access. If vibration is suppressed or unlocking required, keep manual paste.
4. Delete the automation. Sender compatibility remains unverified. Any future intake needs separate permission.
