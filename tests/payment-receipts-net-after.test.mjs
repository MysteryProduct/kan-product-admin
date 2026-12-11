import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import ts from 'typescript';

// The helper is TypeScript and imports the sale-order display code, which this check does not exercise, so that import is stubbed.
const here = dirname(fileURLToPath(import.meta.url));
const path = process.env.RECEIPT_DISPLAY || join(here, '../src/app/admin/payment-receipts/lib/receipt-display.ts');
const { outputText } = ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } });
const stub = `data:text/javascript,${encodeURIComponent('export const formatBaht = String, payable = (o) => o.sale_order_subtotal, valueKept = (o) => o.value_kept, paymentState = () => null;')}`;
const code = outputText.replace('@/app/admin/sale-orders/lib/so-display', stub);
const { canDeleteReceipt, canEditReceipt, customerOf, editLock, lockNote, netAfter, owedAfter, pageLockNote } = await import(`data:text/javascript,${encodeURIComponent(code)}`);

const receipt = (id, code, date, amount) => ({ payment_receipt_id: id, payment_receipt_code: code, payment_date: date, amount_paid: amount });
const paid = receipt('a', 'RE1', '2026-10-01', '1000.00');
const first = receipt('b', 'RE2', '2026-10-31', '-100.00');
const second = receipt('c', 'RE3', '2026-11-01', '-200.00');
const all = [second, paid, first];

test('each refund shows what stood after itself, not after later refunds', () => {
  assert.equal(netAfter(first, all), 900);
  assert.equal(netAfter(second, all), 700);
});

test('two refunds on one date follow the document code', () => {
  const sameDay = receipt('d', 'RE4', '2026-11-01', '-50.00');
  assert.equal(netAfter(second, [...all, sameDay]), 700);
  assert.equal(netAfter(sameDay, [...all, sameDay]), 650);
});

test('a later receipt changes nothing for an earlier one', () => {
  const later = receipt('e', 'RE5', '2026-12-01', '300.00');
  assert.equal(netAfter(first, [...all, later]), 900);
});

test('a custom order with no customer keeps its name, a store order does not (D25)', () => {
  assert.equal(customerOf({ saleOrder: { sale_order_type: 'custom', sale_order_name: 'Custom MUG-103' } }), 'Custom MUG-103');
  assert.equal(customerOf({ saleOrder: { sale_order_type: 'store', sale_order_name: 'Store 12' } }), '—');
});

test('TASK-0421: the printed balance counts the goods returned, and a receipt from before the return keeps its figure', () => {
  // 500 ordered; 100 received, 2 of 5 returned (300 kept), then 200 received.
  const saleOrder = { sale_order_subtotal: 500, value_kept: 300 };
  const x = (id, code, hour, amount, more) => ({ ...receipt(id, code, '2026-12-11', amount), create_date: `2026-12-11T0${hour}:00:00Z`, saleOrder, ...more });
  const early = x('a', 'RE1', 1, '100.00', { before_return: true });
  const back = x('b', 'RE2', 2, '0.00', { payment_receipt_type: 'refund', before_return: true });
  const late = x('c', 'RE3', 3, '200.00', { before_return: false });
  assert.equal(owedAfter(early, [early, back, late]), 400);
  assert.equal(owedAfter(late, [early, back, late]), 0);
  // A second return later: what the order was worth between the two is not known, so nothing is stated.
  assert.equal(owedAfter({ ...late, before_return: true }, [early, back, late]), null);
});

test('TASK-0422: a receipt of a cancelled or unapproved order offers no edit or delete and says why', () => {
  const of = (status, more) => ({ ...receipt('a', 'RE1', '2026-12-11', '100.00'), payment_receipt_type: 'partial', saleOrder: { sale_order_status: status }, ...more });
  for (const [status, reason] of [
    ['cancelled', 'ใบสั่งขายของใบนี้ถูกยกเลิกแล้ว จึงแก้ไขหรือลบไม่ได้'],
    ['pending', 'ใบสั่งขายของใบนี้ยังไม่อนุมัติ จึงแก้ไขหรือลบไม่ได้'],
  ]) {
    assert.deepEqual([canEditReceipt(of(status)), canDeleteReceipt(of(status))], [false, false], status);
    for (const say of [lockNote, pageLockNote, editLock]) assert.equal(say(of(status)), reason);
  }
  for (const status of ['approved', 'partial', 'paid', 'partially_returned']) {
    assert.deepEqual([canEditReceipt(of(status)), canDeleteReceipt(of(status))], [true, true], status);
    for (const say of [lockNote, pageLockNote]) assert.equal(say(of(status)), undefined);
  }
  // A receipt that was locked already keeps its own reason.
  assert.match(lockNote(of('cancelled', { custom_linked: true })), /Custom/);
  assert.match(lockNote(of('cancelled', { gateway_reference: 'chrg_1' })), /หน้าร้านออนไลน์/);
});
