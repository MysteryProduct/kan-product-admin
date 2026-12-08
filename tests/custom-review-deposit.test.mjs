import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import sourceLoader from './load-source.mjs';

// TASK-0394 R1/A2: the deposit group of /admin/custom-review. Inputs take the shape
// GET /custom-request/:id sends: depositPaid and depositCovered are booleans
// (custom-sale-order.service.ts, custom-review.service.ts), depositRequired an amount.
const { depositStatus, depositRows, totalRows } = sourceLoader()('src/lib/custom-review.ts');

const detail = (depositRequired, covered) => ({ depositRequired, depositPaid: covered, depositCovered: covered });

test('covered deposit reads "ชำระแล้ว" with the ok dot (response measured 2026-12-07)', () => {
  assert.deepEqual({ ...depositStatus(detail(50, true)) }, { label: 'ชำระแล้ว', dot: 'ok' });
});

test('deposit not covered reads "ยังไม่ครบ" with the wn dot', () => {
  assert.deepEqual({ ...depositStatus(detail(50, false)) }, { label: 'ยังไม่ครบ', dot: 'wn' });
});

test('a zero deposit the API reports covered reads "ชำระแล้ว"', () => {
  assert.deepEqual({ ...depositStatus(detail(0, true)) }, { label: 'ชำระแล้ว', dot: 'ok' });
});

test('the page never formats the boolean depositPaid as an amount', () => {
  const src = fs.readFileSync(
    new URL('../src/app/admin/custom-review/components/ReviewWorkspace.tsx', import.meta.url),
    'utf8',
  );
  assert.doesNotMatch(src, /depositPaid/);
});

// Q1 (owner 2026-12-08): no paid-amount row; Q2: outstanding is the order's, under "รวม".
const plain = (rows) => JSON.parse(JSON.stringify(rows)); // arrays come from the vm realm

test('the deposit group lists only the required amount (no "ชำระแล้ว ฿…" row)', () => {
  assert.deepEqual(plain(depositRows({ depositRequired: 50 })), [{ label: 'ต้องชำระ', amount: 50 }]);
  assert.deepEqual(plain(depositRows({ depositRequired: 0 })), [{ label: 'ต้องชำระ', amount: 0 }]);
});

test('"ค้างชำระ" follows "รวม" in the total group, with the API outstanding', () => {
  // CU202612010044, GET /custom-request/:id 2026-12-08
  const rows = plain(totalRows({ subtotal: 200, shippingFee: 50, vatRate: 7, total: 250, outstanding: 200 }));
  assert.deepEqual(rows, [
    { label: 'ยอดสินค้า', amount: 200 },
    { label: 'ค่าจัดส่ง', amount: 50 },
    { label: 'รวม', amount: 250, sum: true },
    { label: 'ค้างชำระ', amount: 200 },
  ]);
});

test('a VAT row appears only when the total carries VAT', () => {
  const rows = plain(totalRows({ subtotal: 200, shippingFee: 50, vatRate: 7, total: 267.5, outstanding: 267.5 }));
  assert.deepEqual(rows.map((r) => r.label), ['ยอดสินค้า', 'ค่าจัดส่ง', 'VAT 7%', 'รวม', 'ค้างชำระ']);
  assert.equal(rows[2].amount, 17.5);
});
