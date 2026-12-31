import { useState } from 'react';
import { money, type Entry } from './lib/finance';
import { dayInZone } from './lib/dates';
import { validBooking, parseReceipt, receiptEntry, type Receipt } from './lib/momo';
type Draft = Receipt & { conflict?: boolean };
export function Receipts({
  rows,
  review,
}: {
  rows?: Entry[];
  review: (post: ReturnType<typeof receiptEntry>) => void;
}) {
  const [queue, set] = useState<Draft[]>([]);
  const [message, say] = useState('');
  async function paste(text: string) {
    try {
      const r = await parseReceipt(text);
      set((q) => {
        const old = q.find((x) => x.id === r.id);
        if (old)
          return q.map((x) =>
            x !== old
              ? x
              : {
                  ...x,
                  conflict:
                    x.conflict ||
                    x.day !== r.day ||
                    x.time !== r.time ||
                    x.amount !== r.amount ||
                    x.fee !== r.fee ||
                    x.transfer !== r.transfer ||
                    x.incoming !== r.incoming,
                },
          );
        return q.length >= 10 ? q : [r, ...q];
      });
      say('Check the queue below. Repeated references share one draft.');
    } catch (e) {
      say(e instanceof Error ? e.message : 'Receipt unavailable.');
    }
  }
  const accounts = rows?.filter((x) => x.kind === 'account') ?? [];
  return (
    <details className="receipts">
      <summary>Receipts · MTN MoMo {queue.length ? '(' + queue.length + ')' : ''}</summary>
      <p>
        Paste one completed payment from MobileMoney. Check the sender in Messages. Never paste a PIN or
        verification code.
      </p>
      <textarea
        aria-label="Paste receipt"
        value=""
        autoComplete="off"
        spellCheck={false}
        onChange={() => {}}
        onPaste={(e) => {
          e.preventDefault();
          void paste(e.clipboardData.getData('text/plain'));
        }}
        disabled={queue.length >= 10}
        placeholder="Press and hold to paste a receipt"
      />
      <small>
        {queue.length >= 10 ? 'Queue full. Remove a draft first. ' : ' '}Drafts clear when you leave Money.
        Nothing posts on paste.
      </small>
      <p role="status">{message}</p>
      {queue.map((r) => {
        const saved = rows?.find((x) => x.id === r.id);
        const voided = saved && rows?.some((x) => x.original === r.id);
        const blocked = r.conflict || saved || !rows || !accounts.length;
        return (
          <article key={r.id}>
            <strong>
              {r.incoming ? 'Received' : 'Sent'} · GHS {money(r.amount)}
            </strong>
            <p>
              ••{r.suffix} · {r.time ? r.day + ' · ' + r.time + ' GMT' : 'Date needed from Messages'}
              <br />
              Fee {money(r.fee)}
              {!r.incoming ? (r.time ? ' · Total debit ' : ' · Calculated debit ') + money(r.debit) : ''}
            </p>
            {r.conflict ? (
              <p role="alert">Conflicting details for this reference. Reconcile before reimporting.</p>
            ) : saved ? (
              <p>
                {voided
                  ? 'Voided. Check correction history.'
                  : 'Already recorded. Check the journal before correcting.'}{' '}
                {(r.day && saved.day !== r.day) || saved.minor !== String(r.debit)
                  ? 'Date or amount differs.'
                  : ''}
              </p>
            ) : !rows ? (
              <p>Refresh to check the journal.</p>
            ) : !accounts.length ? (
              <p>Add an account first.</p>
            ) : null}
            {!blocked && <Choice r={r} accounts={accounts} rows={rows!} review={review} />}
            <button
              className="link"
              onClick={() => {
                set((q) => q.filter((x) => x.id !== r.id));
                say('');
              }}
            >
              Remove draft
            </button>
          </article>
        );
      })}
    </details>
  );
}
function Choice({
  r,
  accounts,
  rows,
  review,
}: {
  r: Receipt;
  accounts: Entry[];
  rows: Entry[];
  review: (post: ReturnType<typeof receiptEntry>) => void;
}) {
  const [day, book] = useState(r.day);
  const [wallet, pick] = useState(''),
    [kind, classify] = useState(''),
    [other, select] = useState(''),
    [category, categorize] = useState('');
  const options = (list: Entry[]) =>
    list.map((a) => (
      <option key={a.id} value={a.id}>
        {a.label}
      </option>
    ));
  const transfer = kind === 'transfer';
  const possible =
    wallet &&
    rows.some(
      (e) =>
        e.day === day &&
        (e.src === wallet || e.dest === wallet) &&
        [String(r.amount), String(r.debit)].includes(e.minor) &&
        ['transfer', 'expense', 'income'].includes(e.kind) &&
        !rows.some((v) => v.original === e.id),
    );
  return (
    <>
      {!r.day && (
        <label>
          Booking date from Messages
          <input
            type="date"
            required
            min="1900-01-01"
            max={dayInZone(Date.now(), 'Africa/Accra')}
            value={day}
            onChange={(e) => book(e.target.value)}
          />
        </label>
      )}
      <label>
        MoMo account
        <select
          value={wallet}
          onChange={(e) => {
            pick(e.target.value);
            select('');
          }}
        >
          <option value="">Choose account</option>
          {options(accounts)}
        </select>
      </label>
      <label>
        Record as
        <select
          value={kind}
          onChange={(e) => {
            classify(e.target.value);
            categorize('');
          }}
        >
          <option value="">Choose type</option>
          {!r.transfer && (
            <option value={r.incoming ? 'income' : 'expense'}>
              {r.incoming ? 'Income from someone else' : 'Expense including fee'}
            </option>
          )}
          <option value="transfer">Between my accounts</option>
        </select>
      </label>
      {transfer && (
        <label>
          {r.incoming ? 'From account' : 'To account'}
          <select value={other} onChange={(e) => select(e.target.value)}>
            <option value="">Choose another account</option>
            {options(accounts.filter((a) => a.id !== wallet))}
          </select>
        </label>
      )}
      {!transfer && kind && (
        <label>
          Category
          <select value={category} onChange={(e) => categorize(e.target.value)}>
            <option value="">Uncategorized</option>
            {options(rows.filter((x) => x.kind === 'category'))}
          </select>
        </label>
      )}
      {transfer && r.fee > 0n ? (
        <p>Fee-bearing transfers need separate reconciliation. Recording is blocked.</p>
      ) : possible ? (
        <p>Possible duplicate on this date. Check the journal first.</p>
      ) : (
        <button
          className="primary"
          disabled={
            !validBooking(day) ||
            !kind ||
            !accounts.some((x) => x.id === wallet) ||
            (transfer && (!accounts.some((x) => x.id === other) || other === wallet))
          }
          onClick={() =>
            review({ ...receiptEntry({ ...r, day }, wallet, other, kind), bucket: category || null })
          }
        >
          Review receipt
        </button>
      )}
    </>
  );
}
