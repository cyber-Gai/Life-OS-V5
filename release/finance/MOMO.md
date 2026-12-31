# Ghana MoMo receipt pilot

Review candidate from d17a79d. Frontend only. Keep VITE_FINANCE enabled and optional providers off. No SQL or function rollout. After approval check the served build and service worker, Personal-only Money and a synthetic paste followed by Cancel. Rollback to d17a79d preserves any confirmed journal records.

## Try without posting

Use Personal → Money → Receipts. Copy only one test message from Notes or use Share → Copy if available. Long-press the paste box and tap Paste. There is no native Share target or automatic SMS access. These invented examples follow sanitized MobileMoney patterns. Check the sender yourself. Copied text cannot authenticate it. No originals were used.

    Payment received for GHS 80.00 from SAMPLE PERSON Current Balance: GHS 190.00 . Available Balance: GHS 190.00. Reference: SAMPLE GIFT. Transaction ID: 10000000001. TRANSACTION FEE: 0.00
    Payment made for GHS 42.50 to SAMPLE CONTACT Current Balance: GHS 146.75 . Available Balance: GHS 146.75. Reference: A. Transaction ID: 10000000002. Fee charged: GHS0.75 Tax charged: 0.
    Payment for GHS3.00 to MTN BUNDLE .Current Balance: GHS 143.75. Transaction Id: 10000000003. Fee charged: GHS0.00,Tax Charged 0.

The message body omits date and time. Read the Ghana transaction date from Messages and enter it explicitly. No time is added. Expect a credit of 80.00 and calculated debits of 43.25 and 3.00 respectively. The optional app promotion is discarded. Its URL is never opened. Existing timestamped synthetic fixtures still require their stated outgoing total.

Verify date, amount, fee and direction. Choose the wallet, classification and optional category. Review then cancel synthetic entries. Only Confirm entry writes to the private journal. No money moves. Reject unexpected details and remove the draft. Parsed evidence is fixed, choices editable. Ten drafts maximum in memory. Leaving Money clears the queue. The system clipboard remains under device control.

Outgoing expense includes the verified fee. Incoming payments require zero fee. Choose Between my accounts for own funds. Transfer wording allows only two-account transfers. Fee-bearing transfers, nonzero tax, missing fees, ambiguous notices, reversals and unmatched formats require manual reconciliation. The pilot ignores available and current balances. Compare the computed debit with the statement separately. Check genuine receipts against the statement before confirming.

The operation ID derives from the MTN Ghana reference. The existing owner/workspace key and database transaction lock serialize repeats. Changing wallet, amount or date cannot reuse the reference for a second post. This assumes unique provider references. A repeated reference with changed fields needs investigation. Manual entries or opposite-side receipts with different references cannot be deduplicated reliably. Same-day matches on the selected wallet and amount are held for review, including possible false positives. Check history after an interrupted save. For a correction void with a reason and manually record the replacement with the masked suffix. The original reference remains consumed. No raw text, names or full references enter the journal.

## iPhone acceptance before any automation

Apple documents [Message triggers](https://support.apple.com/guide/shortcuts/communication-triggers-apdd711f9dff/ios) filtered by Sender and Message Contains. Test only with a consenting test sender and synthetic text.

1. In Shortcuts → Automation → Message choose that sender and a unique test phrase such as LIFEOS-TEST-42. Check which run/confirmation choices iOS offers.
2. Inspect the provided input. If message content is available, compare locally with an exact synthetic string. Display only a fixed match/no-match notification. No network, logging, clipboard action or forwarding.
3. Try locked and unlocked. Note iOS version, body availability, whether confirmation/unlock was required and whether nonmatching tests stayed silent. Disable and delete the automation. If body access is missing, continue with selected copy/paste.
4. Test all three examples above on iPhone, including an accidental second paste. Verify the date starts blank and Cancel leaves the ledger unchanged. Check whether Shortcuts exposes a trustworthy message timestamp separately. Never substitute automation run time. Additional transfer, cash-out or reversal patterns require sanitized examples before support.

Any future device intake needs separate approval, revocable device scope, local parsing and draft-only access. No endpoint or secret is provisioned here.
