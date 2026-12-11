import { test } from 'node:test';
import assert from 'node:assert/strict';
import sourceLoader from './load-source.mjs';

// TASK-0421 F3, F8: after a return the page is told the refund the API recorded, not the dialog's own estimate.

const jsx = (type, props) => ({ type, props });
const order = {
  sale_order_id: 'o1',
  sale_order_status: 'partial',
  sale_order_type: 'order',
  sale_order_subtotal: 500,
  saleOrderLists: [{ sale_order_list_id: 'l1', product_variant_id: 'v1', sale_order_list_qty: 5, returned_qty: 0, sale_order_list_price: 100 }],
};

async function returned(received, recorded) {
  // useState in the dialog's order: reference, quantities, busy, error, touched.
  const slots = ['reference', { l1: '2' }, false, null, false];
  let at = 0;
  let told = 'not called';
  let resolve;
  const done = new Promise((finish) => (resolve = finish));
  class SaleOrders {
    async returnSaleOrderItems(id, reference, items) {
      assert.deepEqual([id, reference, items[0].quantity], ['o1', 'reference', 2]);
      return { sale_order_id: id, refund_amount: recorded };
    }
  }
  const Dialog = sourceLoader({
    react: {
      useId: () => 'id',
      useMemo: (fn) => fn(),
      useState: () => [slots[at++], () => {}],
    },
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'fragment' },
    '@/components/Modal': 'modal',
    '@/models/sale-order': SaleOrders,
    '@/lib/api-error': { getApiErrorMessage: String },
    '@/lib/status-tones': { SALE_ORDER_STATUS_TONE: {} },
  })('src/app/admin/sale-orders/components/return-dialog.tsx').default;
  const tree = Dialog({ order, received, onClose() {}, onReturned: (refund) => { told = refund; resolve(); } });
  tree.props.footer.props.children[1].props.onClick();
  await done;
  return told;
}

test('the page is told the refund that was recorded, whatever the dialog worked out', async () => {
  assert.equal(await returned(300, 0), 0);
  // 200 more came in after the page was read: the dialog worked out 0, the API refunded 200.
  assert.equal(await returned(300, 200), 200);
});

test('someone who may not see receipts is told no amount', async () => {
  assert.equal(await returned(undefined, 200), undefined);
});
