import { expect, it } from 'vitest';
import { parseReceipt, receiptEntry } from '../../src/lib/momo';
const sent =
  'MTN MoMo: Payment sent successfully to Example Shop. Amount: GHS 20.00. Fee: GHS 0.50. Total debit: GHS 20.50. Transaction ID: 1234567890. Date: 2025-01-01 10:30 GMT.';
const received =
  'MTN MoMo: Payment received successfully. Amount: GHS 13.75. Fee: GHS 0.00. Transaction ID: 9876543210. Date: 2025-01-02 18:00.';
it('keeps a stable provider identity across simultaneous delivery, amount and wallet changes', async () => {
  const [a, b, c] = await Promise.all(
    [sent, sent.replace(' ', '  '), sent.replace('20.00', '21.00').replace('20.50', '21.50')].map((s) =>
      parseReceipt(s),
    ),
  );
  expect(a).toEqual(b);
  expect(a.id).toBe(c.id);
  const post = receiptEntry(a, 'wallet', '', 'expense');
  expect(post.op).toBe(receiptEntry(c, 'other', '', 'expense').op);
  expect(post.minor).toBe('2050');
  expect(JSON.stringify(post)).not.toMatch(/Example Shop|1234567890/);
  expect(() => receiptEntry(a, 'wallet', 'other', 'transfer')).toThrow();
  expect(() => receiptEntry(a, 'wallet', '', 'income')).toThrow();
});
it('preserves direction and requires explicit classification', async () => {
  const a = await parseReceipt(received);
  expect(receiptEntry(a, 'w', '', 'income').minor).toBe('1375');
  expect(() => receiptEntry(a, 'w', '', '')).toThrow();
  const b = await parseReceipt(received.replace('Payment', 'Transfer'));
  expect(() => receiptEntry(b, 'w', '', 'income')).toThrow();
  expect(() => receiptEntry(b, 'w', 'w', 'transfer')).toThrow();
  expect(receiptEntry(b, 'w', 's', 'transfer')).toMatchObject({
    account: 's',
    destination: 'w',
    action: 'transfer',
  });
  const c = await parseReceipt(
    sent.replace('0.50. Total', '0.00. Total').replace('20.50', '20.00').replace('Payment', 'Transfer'),
  );
  expect(receiptEntry(c, 'w', 's', 'transfer')).toMatchObject({ account: 'w', destination: 's' });
});
it.each(['pending', 'failed', 'cancelled', 'Promo', 'OTP', 'PIN', 'reversal', 'reversed', 'refund', 'code'])(
  'rejects %s',
  async (x) => {
    await expect(parseReceipt(sent.replace('Example Shop', x))).rejects.toThrow();
  },
);
it.each([
  sent + sent,
  sent.replace('20.50', '20.00'),
  sent.replace('2025-01-01', '2025-02-31'),
  received.replace('0.00', '1.00'),
  sent.replace('GHS', 'USD'),
  sent.replace('10:30', '25:00'),
  sent.replace('sent', 'received'),
  received.replace('2025', '2099'),
  sent.replace('1234567890', ''),
  sent.replace(' Fee: GHS 0.50.', ''),
])('rejects unsupported evidence %#', async (s) => {
  await expect(parseReceipt(s)).rejects.toThrow();
});

const credit =
  'Payment received for GHS 80.00 from SAMPLE PERSON Current Balance: GHS 190.00 . Available Balance: GHS 190.00. Reference: SAMPLE GIFT. Transaction ID: 10000000001. TRANSACTION FEE: 0.00';
const ad =
  'Download the MoMo App for a Faster & Easier Experience. Click here: https://example.invalid/sample';
const debit =
  'Payment made for GHS 42.50 to SAMPLE CONTACT Current Balance: GHS 146.75 . Available Balance: GHS 146.75. Reference: A. Transaction ID: 10000000002. Fee charged: GHS0.75 Tax charged: 0. ' +
  ad;
const bundle =
  'Payment for GHS3.00 to MTN BUNDLE .Current Balance: GHS 143.75. Transaction Id: 10000000003. Fee charged: GHS0.00,Tax Charged 0.' +
  ad;
const variant =
  'Payment made for GHS 8.00 to SAMPLE CONTACT Current Balance: GHS 133.75 . Reference: SAMPLE. Transaction ID: 10000000004. Fee charged: GHS 2.00 TAX charged: GHS 0.00.';
it.each([
  [credit, true, 8000n, 0n],
  [debit, false, 4250n, 75n],
  [bundle, false, 300n, 0n],
  [variant, false, 800n, 200n],
] as const)('extracts only evidence from MobileMoney template %#', async (s, incoming, amount, fee) => {
  const r = await parseReceipt(s);
  expect(r).toMatchObject({ incoming, amount, fee, debit: amount + fee, day: '', time: '' });
  const kind = incoming ? 'income' : 'expense';
  for (const day of ['', '2025-02-29', '2099-01-01'])
    expect(() => receiptEntry({ ...r, day }, 'wallet', '', kind)).toThrow();
  const post = receiptEntry({ ...r, day: '2025-02-01' }, 'wallet', '', kind);
  expect(post.booked).toBe('2025-02-01');
  expect(post.minor).toBe(String(amount + fee));
  expect(JSON.stringify([r, post], (_, v) => (typeof v === 'bigint' ? String(v) : v))).not.toMatch(
    /SAMPLE|CONTACT|BUNDLE|https|1000000000|146\.75|190\.00|133\.75|143\.75|GMT/,
  );
});
it.each([
  credit.replace('from', 'to'),
  credit.replace('SAMPLE PERSON', 'OTP'),
  credit.replace('SAMPLE GIFT', 'FAILED'),
  debit.replace('A. Transaction', 'pending. Transaction'),
  variant.replace('0.00.', '1.00.'),
  bundle.replace('MTN BUNDLE', 'PIN'),
  credit + credit,
  credit.replace('TRANSACTION FEE', 'Unknown'),
  debit.replace('made', 'reversed'),
  bundle.replace('Payment', 'Cancelled payment'),
  debit.replace('Fee charged: GHS0.75', ''),
  ad,
])('rejects ambiguous or unsafe payment %#', async (s) => {
  await expect(parseReceipt(s)).rejects.toThrow();
});
it('ignores free text and promotions for duplicate checks', async () => {
  const a = await parseReceipt(debit);
  const b = await parseReceipt(
    debit
      .replace('SAMPLE CONTACT', 'EXAMPLE')
      .replace(ad, '')
      .replace(/146.75/g, '42.00'),
  );
  expect(a).toEqual(b);
});
