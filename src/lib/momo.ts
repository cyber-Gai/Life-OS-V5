import { isDay } from './dates';
import { pesewas, money } from './finance';

// Provisional synthetic grammar. Never keep unparsed text, names or telephone numbers.
export async function parseReceipt(raw: string, now = Date.now()) {
  const ignored = 'Unsupported notice. Paste one successful MTN MoMo receipt in the pilot format.';
  if (raw.length > 500 || /[^\x20-\x7e\r\n\t]/.test(raw)) throw Error(ignored);
  const s = raw.trim().replace(/\s+/g, ' ');
  if (/\b(otp|pin|password|code|failed|pending|cancelled|promo)\b/i.test(s)) throw Error(ignored);
  if (/\b(reversal|reversed|refund)\b/i.test(s))
    throw Error('Possible reversal. Check the original journal entry before correcting it.');
  const m =
    /^MTN MoMo: (Payment received|Payment sent|Transfer received|Transfer sent) successfully(?: (from|to) [A-Za-z ]{1,35})?\. Amount: GHS (\d{1,10}\.\d{2})\. Fee: GHS (\d{1,10}\.\d{2})\.(?: Total debit: GHS (\d{1,10}\.\d{2})\.)? Transaction ID: (\d{8,18})\. Date: (20\d\d-\d\d-\d\d) ([01]\d|2[0-3]):([0-5]\d)(?: GMT)?\.?$/i.exec(
      s,
    );
  if (!m) throw Error(ignored);
  const [, direction, prep, value, charge, total, ref, day, hour, min] = m;
  const time = hour + ':' + min;
  const incoming = /received/i.test(direction);
  if (prep && prep.toLowerCase() !== (incoming ? 'from' : 'to')) throw Error(ignored);
  if (!isDay(day) || Date.parse(day + 'T' + time + ':00Z') > now)
    throw Error('Check the Ghana date and time.');
  const amount = pesewas(value),
    fee = pesewas(charge),
    debit = amount + fee;
  if (
    !amount ||
    debit > 999999999999n ||
    (incoming ? !!total || fee !== 0n : !total || pesewas(total) !== debit)
  )
    throw Error('Amount, fee or total cannot be reconciled. Check the statement.');
  // finance_post scopes IDs to owner + workspace. Keep the same ID even on account reassignment.
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('gh:mtn:momo:' + ref));
  const hex = Array.from(new Uint8Array(bytes), (x) => x.toString(16).padStart(2, '0')).join('');
  const id = [
    hex.slice(0, 8),
    hex.slice(8, 12),
    '8' + hex.slice(13, 16),
    'a' + hex.slice(17, 20),
    hex.slice(20, 32),
  ].join('-');
  return {
    id,
    day,
    time,
    incoming,
    amount,
    fee,
    debit,
    transfer: /transfer/i.test(direction),
    suffix: ref.slice(-4),
  };
}
export type Receipt = Awaited<ReturnType<typeof parseReceipt>>;
export function receiptEntry(r: Receipt, wallet: string, other: string, kind: string) {
  if (!wallet) throw Error('Choose the MoMo account.');
  const transfer = kind === 'transfer';
  if (!transfer && (r.transfer || kind !== (r.incoming ? 'income' : 'expense')))
    throw Error('Confirm the transaction type.');
  if (transfer && (r.fee || !other || other === wallet))
    throw Error('Transfers require two different accounts and zero fee in this pilot.');
  const reverse = transfer && r.incoming;
  return {
    op: r.id,
    action: transfer ? ('transfer' as const) : r.incoming ? ('income' as const) : ('expense' as const),
    minor: String(r.debit),
    booked: r.day,
    title:
      'MTN MoMo •' +
      r.suffix +
      ' · ' +
      r.time +
      ' GMT · ' +
      (r.incoming ? 'In' : 'Out') +
      ' ' +
      money(r.amount) +
      ' · Fee ' +
      money(r.fee),
    account: reverse ? other : wallet,
    destination: transfer ? (reverse ? wallet : other) : null,
    bucket: null as string | null,
    target: null,
  };
}
