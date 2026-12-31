import { dayInZone, isDay } from './dates';
import { pesewas, money } from './finance';

// MobileMoney payment notices have no booking date. Ignore balance values,
// free text and the known trailing promotion. Never resolve a pasted link.
function mobilePayment(input: string, ignored: string) {
  const s = input
    .replace(
      /\.?\s*Download the MoMo App for a Faster &(?:amp;)? Easier Experience\.\s*Click here:\s*https:\/\/[^\s]{1,180}$/i,
      '',
    )
    .trim();
  const head =
    /^Payment( received| made)? for GHS\s*(\d{1,10}\.\d{2}) (from|to) ([A-Za-z0-9 &'()-]{1,60}?)\s*\.?\s*Current Balance:\s*GHS\s*\d{1,10}\.\d{2}\s*\.\s*/i.exec(
      s,
    );
  if (!head) throw Error(ignored);
  const incoming = head[1]?.toLowerCase() === ' received';
  if (incoming !== (head[3].toLowerCase() === 'from')) throw Error(ignored);
  const tail =
    /^(?:Available Balance:\s*GHS\s*\d{1,10}\.\d{2}\s*\.\s*)?(?:Reference:\s*[A-Za-z0-9 &'()/-]{0,80}\.\s*)?Transaction ID:\s*(\d{8,18})\.\s*(.+)$/i.exec(
      s.slice(head[0].length),
    );
  if (!tail) throw Error(ignored);
  const fees = incoming
    ? /^TRANSACTION FEE:\s*(?:GHS\s*)?(0(?:\.00)?)\.?$/i.exec(tail[2])
    : /^Fee charged:\s*(?:GHS\s*)?(\d{1,10}\.\d{2}|0)(?:,\s*|\s+)Tax charged:?\s*(?:GHS\s*)?0(?:\.00)?\.?$/i.exec(
        tail[2],
      );
  if (!fees) throw Error('Missing or unsupported fee or tax. Reconcile with the statement.');
  return {
    value: head[2],
    charge: fees[1],
    ref: tail[1],
    incoming,
    transfer: false,
    day: '',
    time: '',
    total: undefined,
  };
}
export function validBooking(day: string, now = Date.now()) {
  return isDay(day) && day >= '1900-01-01' && day <= dayInZone(now, 'Africa/Accra');
}

export async function parseReceipt(raw: string, now = Date.now()) {
  const ignored = 'Unsupported notice. Paste one successful MTN MoMo receipt in the pilot format.';
  if (raw.length > 700 || /[^\x20-\x7e\r\n\t]/.test(raw)) throw Error(ignored);
  const s = raw.trim().replace(/\s+/g, ' ');
  if (
    /\b(otp|pin|password|code|fail(?:ed|ure)?|pending|cancel(?:led|ed)?|promo|declined|unsuccessful|processing|rejected|passcode|verification|unsent)\b/i.test(
      s,
    )
  )
    throw Error(ignored);
  if (/\b(reversal|reversed|refund)\b/i.test(s))
    throw Error('Possible reversal. Check the original journal entry before correcting it.');
  const m =
    /^MTN MoMo: (Payment received|Payment sent|Transfer received|Transfer sent) successfully(?: (from|to) [A-Za-z ]{1,35})?\. Amount: GHS (\d{1,10}\.\d{2})\. Fee: GHS (\d{1,10}\.\d{2})\.(?: Total debit: GHS (\d{1,10}\.\d{2})\.)? Transaction ID: (\d{8,18})\. Date: (20\d\d-\d\d-\d\d) ([01]\d|2[0-3]):([0-5]\d)(?: GMT)?\.?$/i.exec(
      s,
    );
  const { value, charge, ref, incoming, transfer, day, time, total } = m
    ? {
        value: m[3],
        charge: m[4],
        ref: m[6],
        incoming: /received/i.test(m[1]),
        transfer: /transfer/i.test(m[1]),
        day: m[7],
        time: m[8] + ':' + m[9],
        total: m[5],
      }
    : mobilePayment(s, ignored);
  if (m?.[2] && m[2].toLowerCase() !== (incoming ? 'from' : 'to')) throw Error(ignored);
  if (m && (!isDay(day) || Date.parse(day + 'T' + time + ':00Z') > now))
    throw Error('Check the Ghana date and time.');
  const amount = pesewas(value),
    fee = pesewas(charge),
    debit = amount + fee;
  if (
    !amount ||
    debit > 999999999999n ||
    (incoming ? !!total || fee !== 0n : !!m && (!total || pesewas(total) !== debit))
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
    transfer,
    suffix: ref.slice(-4),
  };
}
export type Receipt = Awaited<ReturnType<typeof parseReceipt>>;
export function receiptEntry(r: Receipt, wallet: string, other: string, kind: string) {
  if (!validBooking(r.day)) throw Error('Choose the booking date from Messages.');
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
      (r.time ? r.time + ' GMT · ' : '') +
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
