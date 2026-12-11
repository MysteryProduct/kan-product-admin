import { test } from 'node:test';
import assert from 'node:assert/strict';
import sourceLoader from './load-source.mjs';

// TASK-0421 F2: settled returned orders keep their status for good, so they must not push owing orders out of the picker.

const order = (id, status, paid) => ({ sale_order_id: id, sale_order_status: status, sale_order_type: 'order', sale_order_subtotal: 500, amount_paid: paid, saleOrderLists: [] });
const settled = (id) => order(id, 'partially_returned', 500);

function picker(pages) {
  const asked = [];
  class SaleOrders {
    async getSaleOrders(page) {
      asked.push(page);
      return { data: pages[page - 1], meta: { last_page: pages.length } };
    }
  }
  const empty = class {};
  const { findReceivable } = sourceLoader({
    react: {},
    'js-cookie': {},
    '@/components/LoadErrorBanner': {},
    '@/lib/api-error': {},
    '@/lib/status-tones': { SALE_ORDER_STATUS_TONE: {} },
    '@/models/bank-account': empty,
    '@/models/payment-receipt': empty,
    '@/models/sale-order': SaleOrders,
  })('src/app/admin/payment-receipts/hooks/useReceiptForm.ts');
  return { findReceivable, asked };
}

test('pages of settled returned orders do not hide one that owes', async () => {
  const { findReceivable, asked } = picker([[settled('a'), settled('b')], [settled('c')], [order('d', 'partially_returned', 100), order('e', 'approved', 0)]]);
  assert.deepEqual([...(await findReceivable())].map((item) => item.sale_order_id), ['d', 'e']);
  assert.deepEqual(asked, [1, 2, 3]);
});

test('reading stops once enough orders can be picked', async () => {
  const many = Array.from({ length: 20 }, (_, index) => order(`o${index}`, 'approved', 0));
  const { findReceivable, asked } = picker([many, many]);
  assert.equal((await findReceivable()).length, 20);
  assert.deepEqual(asked, [1]);
});
