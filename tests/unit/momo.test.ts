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
