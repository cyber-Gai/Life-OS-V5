# Ghana MoMo receipt pilot

Review candidate from d17a79d. Frontend only. Keep VITE_FINANCE enabled and optional providers off. No SQL or function rollout. After approval check the served build and service worker, Personal-only Money and a synthetic paste followed by Cancel. Rollback to d17a79d preserves any confirmed journal records.

## Try without posting

Use Personal → Money → Receipts. Copy only one test message from Notes or use Share → Copy if available. Long-press the paste box and tap Paste. There is no native Share target or automatic SMS access. These fixtures describe an intentionally narrow grammar. MTN wording and sender authenticity are unverified.

    MTN MoMo: Payment sent successfully to Example Shop. Amount: GHS 20.00. Fee: GHS 0.50. Total debit: GHS 20.50. Transaction ID: 1234567890. Date: 2025-01-01 10:30 GMT.
    MTN MoMo: Payment received successfully. Amount: GHS 13.75. Fee: GHS 0.00. Transaction ID: 9876543210. Date: 2025-01-02 18:00.

Verify date, amount, fee and direction. Choose the wallet, classification and optional category. Review then cancel synthetic entries. Only Confirm entry writes to the private journal. No money moves. Reject unexpected details and remove the draft. Parsed evidence is fixed, choices editable. Ten drafts maximum in memory. Leaving Money clears the queue. The system clipboard remains under device control.

Outgoing expense includes the verified fee. Incoming payments require zero fee. Choose Between my accounts for own funds. Transfer wording allows only two-account transfers. Fee-bearing transfers, missing totals, ambiguous notices, reversals and unmatched formats require manual reconciliation. No balance is inferred. Check genuine receipts against the statement before confirming.

The operation ID derives from the MTN Ghana reference. The existing owner/workspace key and database transaction lock serialize repeats. Changing wallet, amount or date cannot reuse the reference for a second post. This assumes unique provider references. A repeated reference with changed fields needs investigation. Manual entries or opposite-side receipts with different references cannot be deduplicated reliably. Same-day matches on the selected wallet and amount are held for review, including possible false positives. Check history after an interrupted save. For a correction void with a reason and manually record the replacement with the masked suffix. The original reference remains consumed. No raw text, names or full references enter the journal.

## iPhone acceptance before any automation

Apple documents [Message triggers](https://support.apple.com/guide/shortcuts/communication-triggers-apdd711f9dff/ios) filtered by Sender and Message Contains. Test only with a consenting test sender and synthetic text.

1. In Shortcuts → Automation → Message choose that sender and a unique test phrase such as LIFEOS-TEST-42. Check which run/confirmation choices iOS offers.
2. Inspect the provided input. If message content is available, compare locally with an exact synthetic string. Display only a fixed match/no-match notification. No network, logging, clipboard action or forwarding.
3. Try locked and unlocked. Note iOS version, body availability, whether confirmation/unlock was required and whether nonmatching tests stayed silent. Disable and delete the automation. If body access is missing, continue with selected copy/paste.
4. Before expanding the grammar collect sanitized examples of incoming payments, outgoing payments with and without fees, merchant purchases, own transfers and reversals. Preserve punctuation, labels, timestamps and internally consistent invented amounts. Replace names, numbers, IDs and balances with synthetic equivalents. Never supply a PIN, OTP or full message history.

Any future device intake needs separate approval, revocable device scope, local parsing and draft-only access. No endpoint or secret is provisioned here.
