import {Receipts} from './Receipts';
import type {MoneyDraft} from './lib/inbox';
import { useEffect, useRef, useState } from 'react';
import { supabase } from './lib/supabase';
import { dayInZone } from './lib/dates';
import { kinds, money, period, pesewas, totals, type Entry, type Kind } from './lib/finance';
import { Icon } from './marks';
import './finance.css';

const today = () => dayInZone(Date.now(), 'Africa/Accra');
type Post = {
  op: string;
  ws: string;
  action: Kind;
  minor: string;
  booked: string;
  title: string;
  account: string | null;
  destination: string | null;
  bucket: string | null;
  target: string | null;
};

export function Finance({ ws, uid,draft,finish }: { ws: string; uid: string; draft?:MoneyDraft; finish:(id:string)=>void }) {
  const [receipt,markReceipt]=useState(false);
  const [rows, setRows] = useState<Entry[]>();
  const [weekly, setWeekly] = useState(false);
  const [offset, setOffset] = useState(0);
  const [kind, edit] = useState<Kind>();
  const [target, setTarget] = useState<Entry>();
  const [review, setReview] = useState<Post>();
  const [message, say] = useState('');
  const [refreshed, stamp] = useState('');
  const [pending, setPending] = useState(false);
  const [uncertain, lock] = useState(false);
  const active = useRef(false),
    request = useRef(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const marker = 'life:finance:' + uid + ':' + ws;
  async function load() {
    const ticket = ++request.current;
    setRows(undefined);
    say('Checking balances…');
    try {
      if (!navigator.onLine || (await supabase.auth.getSession()).data.session?.user.id !== uid)
        throw Error();
      const { data, error } = await supabase.rpc('finance_snapshot', { ws });
      if (ticket !== request.current) return;
      if (error || !Array.isArray(data)) throw Error();
      const last = sessionStorage.getItem(marker);
      const found = last && data.some((r) => r.id === last);
      if (found) sessionStorage.removeItem(marker);
      stamp(
        new Date().toLocaleTimeString('en-GB', {
          timeZone: 'Africa/Accra',
          hour: '2-digit',
          minute: '2-digit',
        }),
      );
      setRows(data);
      say(
        found
          ? 'Entry confirmed.'
          : last
            ? 'Previous save unconfirmed. Check history before re-entering the same details.'
            : '',
      );
    } catch {
      if (ticket === request.current)
        say('Balances unavailable. Reconnect and refresh before recording money.');
    }
  }
  useEffect(() => {
    void load();
    const refresh = () => {
      if (!dialog.current?.open && !active.current) void load();
    };
    window.addEventListener('online', refresh);
    window.addEventListener('offline', refresh);
    return () => {
      ++request.current;
      window.removeEventListener('online', refresh);
      window.removeEventListener('offline', refresh);
    };
  }, [ws]);
  const accounts = rows?.filter((r) => r.kind === 'account') ?? [];
  const categories = rows?.filter((r) => r.kind === 'category') ?? [];
  const names = new Map(rows?.map((r) => [r.id, r.label]));
  const name = (id: string | null) => (id ? names.get(id) : 'Uncategorized');
  const [from, to] = period(today(), weekly, offset);
  const { income, expense, net, spend, balance, voided } = totals(rows ?? [], from, to);
  const [source,fromInbox]=useState<MoneyDraft>();
  const [problem, setProblem] = useState('');
  function open(action: Kind, original?: Entry) {
    setTarget(original);
    edit(action);
    setReview(undefined);
    lock(false);
    setProblem('');
    dialog.current?.showModal();
  }
  function preview(form: HTMLFormElement) {
    if (!kind) return;
    const fields = new FormData(form);
    const value = (n: string) => String(fields.get(n) ?? '').trim();
    try {
      const amount = pesewas(value('amount') || '0');
      if (
        (kind === 'adjust' && !amount) ||
        (['transfer', 'income', 'expense'].includes(kind) && amount <= 0n)
      )
        throw Error('Enter a positive amount, or a nonzero signed adjustment.');
      if (kind === 'transfer' && value('src') === value('dest'))
        throw Error('Choose two different accounts.');
      if (['void', 'account', 'adjust', 'category'].includes(kind) && !value('title'))
        throw Error('Enter a name or reason.');
      setReview({
        op: sessionStorage.getItem(marker) ?? source?.id ?? crypto.randomUUID(),
        ws,
        action: kind,
        minor: String(amount),
        booked: value('day') || today(),
        title: value('title'),
        account: value('src') || null,
        destination: value('dest') || null,
        bucket: value('category') || null,
        target: target?.id ?? null,
      });
      setProblem('');
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Check the entry.');
    }
  }
  async function post() {
    if (!review || active.current) return;
    active.current = true;
    setPending(true);
    try {
      if (!navigator.onLine || (await supabase.auth.getSession()).data.session?.user.id !== uid) {
        setProblem('Reconnect with the same account before confirming.');
        return;
      }
      if(!receipt)sessionStorage.setItem(marker, review.op);
      const { data, error } = await supabase.rpc('finance_post', review);
      if (error && ['23505', '23514', 'P0001', '22007', '22008'].includes(error.code)) {
        if (error.message === 'operation mismatch') {
          if(receipt){dialog.current?.close();await load();say('Reference conflict. Check the existing journal entry.');return}
          throw Error();
        }
        sessionStorage.removeItem(marker);
        lock(false);
        if(receipt){dialog.current?.close();say('Receipt rejected. Refresh and review the account details.');return}
        setReview(undefined);
        setProblem('Entry rejected. Check names, dates and account choices, or refresh the journal.');
        return;
      }
      if (error || data !== review.op) throw Error();
      if(source)finish(source.id);
      dialog.current?.close();
      await load();
    } catch {
      lock(true);
      setProblem('Save unconfirmed. Retry the same entry or close and refresh to check the journal.');
    } finally {
      active.current = false;
      setPending(false);
    }
  }
  const accountsList = accounts.map((a) => (
    <option key={a.id} value={a.id}>
      {a.label}
    </option>
  ));
  const signed = kind === 'adjust' || kind === 'account';
  const entry = kind && !['account', 'category', 'void'].includes(kind);
  return (
    <section className="finance">
      <div className="heading">
        <h1>Money</h1>
        <button disabled={pending} onClick={load}>
          Refresh
        </button>
      </div>
      <div role="status">{message}</div>
      <Receipts rows={rows} review={entry=>{
        if(!rows||active.current||rows.some(x=>x.id===entry.op))return;
        if(sessionStorage.getItem(marker)&&sessionStorage.getItem(marker)!==entry.op){say('Check the previous save before recording a receipt.');return}
        open(entry.action);markReceipt(true);setReview({...entry,ws});
      }}/>
      {rows && (
        <>
          <div className="hero">
            <small>Combined balance · GHS</small>
            <h2>{money(balance)}</h2>
            <small>All accounts · {refreshed} GMT</small>
          </div>
          {draft && <section className="handoff">
            <h3>From Gai · Draft only</h3><p>{draft.kind} · GHS {draft.amount} · {draft.title}</p>
            {accounts.length?<button onClick={()=>{fromInbox(draft);open(draft.kind)}}>Choose account and review</button>:<p>Add an account first. This draft stays in your session inbox.</p>}
          </section>}
          <div className="moneyActions">
            {accounts.length > 0 && (
              <button className="primary" onClick={() => open('expense')}>
                <Icon name="plus" />
                Record entry
              </button>
            )}
            <button className={accounts.length ? 'link' : 'primary'} onClick={() => open('account')}>
              <Icon name="plus" />
              Account
            </button>
            <button className="link" onClick={() => open('category')}>
              <Icon name="plus" />
              Category
            </button>
          </div>
          {!accounts.length && (
            <p>Start with a name and an opening balance. Use nicknames only. No bank details or payments.</p>
          )}
          <div className="moneyGrid">
            <div>
              <section className="panel list">
                <h3>Accounts</h3>
                {accounts.map((a) => (
                  <div className="line" key={a.id}>
                    <span>{a.label}</span>
                    <b>{money(BigInt(a.balance!))}</b>
                  </div>
                ))}
                {accounts.length > 0 && (
                  <button className="link" onClick={() => open('adjust')}>
                    Correct a balance
                  </button>
                )}
              </section>
              <section className="panel list">
                <h3>Cash flow</h3>
                <div className="moneyActions">
                  <button
                    aria-label="Previous period"
                    disabled={offset <= -1200}
                    onClick={() => setOffset(offset - 1)}
                  >
                    ‹
                  </button>
                  <select
                    aria-label="Period"
                    value={weekly ? 'week' : 'month'}
                    onChange={(e) => {
                      setWeekly(e.target.value === 'week');
                      setOffset(0);
                    }}
                  >
                    <option value="month">Monthly</option>
                    <option value="week">Weekly</option>
                  </select>
                  <button disabled={!offset} aria-label="Next period" onClick={() => setOffset(offset + 1)}>
                    ›
                  </button>
                </div>
                <small>
                  {from} – {to} · GHS
                </small>
                <div className="line">
                  Income <b>{money(income)}</b>
                </div>
                <div className="line">
                  Spending <b>{money(expense)}</b>
                </div>
                <div className="line">
                  Net cash flow <b>{money(net)}</b>
                </div>
                <h4>Spending by category</h4>
                {!spend.size && <small>No spending in this period.</small>}
                {[...spend]
                  .sort((a, b) => (a[1] > b[1] ? -1 : 1))
                  .map(([id, n]) => (
                    <div key={id ?? 'none'}>
                      <div className="line">
                        {name(id)} <b>{money(n)}</b>
                      </div>
                      <progress aria-label={name(id)} value={Number((n * 10000n) / expense)} max={10000} />
                    </div>
                  ))}
              </section>
            </div>
            <section className="panel list journal">
              <h3>Journal</h3>
              <small>All dates · GHS · Ghana time</small>
              {!rows.length && <p>No entries yet.</p>}
              {rows.map((r) => {
                const correction = voided.get(r.id);
                return (
                  <div className="record" key={r.id}>
                    <div className={'line ' + r.kind}>
                      <b>{kinds[r.kind]}</b>
                      {r.kind !== 'category' && r.kind !== 'void' && (
                        <strong>
                          {r.kind === 'expense' ? '−' : r.kind === 'income' ? '+' : ''}
                          {money(BigInt(r.minor))}
                        </strong>
                      )}
                    </div>
                    {r.label && <div>{r.label}</div>}
                    {r.src && (
                      <div>
                        {name(r.src)}
                        {r.dest ? ' → ' + name(r.dest) : ''}
                        {r.category ? ' · ' + name(r.category) : ''}
                      </div>
                    )}
                    <small>
                      {r.day}
                      {correction ? ' · Voided' : ''}
                    </small>
                    <details>
                      <summary>Entry details</summary>
                      <small>
                        Recorded {r.recorded} · {r.id}
                      </small>
                      {r.original && <p>Voids {r.original}</p>}
                      {correction && (
                        <p>
                          Voided · {correction.label} · {correction.recorded}
                        </p>
                      )}
                      {r.src && !correction && (
                        <button className="danger" onClick={() => open('void', r)}>
                          Void entry
                        </button>
                      )}
                    </details>
                  </div>
                );
              })}
            </section>
          </div>
        </>
      )}
      <dialog
        ref={dialog}
        aria-labelledby="finance-title"
        onCancel={(e) => {
          if (active.current) e.preventDefault();
        }}
        onClose={() => {
          markReceipt(false);
          fromInbox(undefined);
          edit(undefined);
          setReview(undefined);
          if (uncertain || !navigator.onLine) void load();
        }}
      >
        <h2 id="finance-title">{review ? 'Review entry' : kind && kinds[kind]}</h2>
        {kind && !receipt && (
          <form
            hidden={!!review}
            onSubmit={(e) => {
              e.preventDefault();
              preview(e.currentTarget);
            }}
          >
            {entry && kind !== 'adjust' && (
              <label>
                Type
                <select value={kind} onChange={(e) => edit(e.target.value as Kind)}>
                  <option value="expense">Expense</option>
                  <option value="income">Income</option>
                  <option value="transfer" disabled={accounts.length < 2}>
                    Transfer
                  </option>
                </select>
              </label>
            )}
            {entry && (
              <label>
                Account
                <select required name="src" defaultValue={source?'':undefined}>
                  {source&&<option value="">Choose account</option>}
                  {accountsList}
                </select>
              </label>
            )}
            {kind === 'transfer' && (
              <label>
                Destination
                <select required name="dest">
                  <option value="">Choose account</option>
                  {accountsList}
                </select>
              </label>
            )}
            {(kind === 'income' || kind === 'expense') && (
              <label>
                Category
                <select name="category">
                  <option value="">Uncategorized</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {kind !== 'void' && kind !== 'category' && (
              <label>
                {kind === 'account' ? 'Opening balance' : kind === 'adjust' ? 'Signed change' : 'Amount'}{' '}
                (GHS)
                <input
                  defaultValue={source?.amount}
                  name="amount"
                  required
                  inputMode={signed ? 'text' : 'decimal'}
                  placeholder={signed ? '0.00 or -10.00' : '0.00'}
                />
              </label>
            )}
            {kind === 'adjust' && (
              <small>
                Enter the difference, positive or negative. Adjustments do not count as cash flow.
              </small>
            )}
            {entry && (
              <label>
                Date
                <input
                  type="date"
                  name="day"
                  required
                  min="1900-01-01"
                  max={today()}
                  defaultValue={source?.day??today()}
                />
              </label>
            )}
            <label>
              {kind === 'account' || kind === 'category'
                ? 'Name'
                : kind === 'adjust' || kind === 'void'
                  ? 'Reason'
                  : 'Note (optional)'}
              <input defaultValue={source?.title} name="title" maxLength={100} required={!entry || kind === 'adjust'} />
            </label>
            <button className="primary">Review</button>
          </form>
        )}
        {target && (
          <p>
            Remove {kinds[target.kind]} · {money(BigInt(target.minor))} GHS · {name(target.src)}
            {target.dest ? ' → ' + name(target.dest) : ''} · {target.day} · {target.label} from totals.
            History stays visible.
          </p>
        )}
        {review && (
          <>
            <p>
              {kinds[review.action]} · {review.booked}
            </p>
            {kind !== 'category' && kind !== 'void' && <h3>GHS {money(BigInt(review.minor))}</h3>}
            {review.account && (
              <p>
                {name(review.account)}
                {review.destination ? ' → ' + name(review.destination) : ''}
                {review.bucket ? ' · ' + name(review.bucket) : ''}
              </p>
            )}
            <p>{review.title}</p>
            <button disabled={pending} className="primary" onClick={post}>
              {uncertain ? 'Retry entry' : 'Confirm entry'}
            </button>
            {!uncertain && (
              <button disabled={pending} onClick={() => receipt?dialog.current?.close():setReview(undefined)}>
                Edit
              </button>
            )}
          </>
        )}
        {problem && <p role="alert">{problem}</p>}
        <button disabled={pending} className="link" onClick={() => dialog.current?.close()}>
          {uncertain ? 'Close and check' : 'Cancel'}
        </button>
      </dialog>
    </section>
  );
}
