import { test } from 'node:test';
import assert from 'node:assert/strict';
import sourceLoader from './load-source.mjs';

// TASK-0446: the held card request list's own decisions, called as functions;
// layout and the close flow are checked in the browser (A8).

const jsx = (type, props) => ({ type, props });
const list = sourceLoader({
  react: { useEffect: () => {}, useId: () => 'id', useRef: (value) => ({ current: value }), useState: (value) => [value, () => {}] },
  'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'fragment' },
  axios: { isAxiosError: () => false },
  '@/components/LoadErrorBanner': 'div',
  '@/components/Modal': 'div',
  '@/components/StatusBadge': 'span',
  '@/hooks/useMediaQuery': { useIsPhone: () => false },
  '@/lib/api-error': { getApiErrorMessage: () => '' },
  '@/lib/date-format': { formatThaiDateTime: (value) => value },
  '@/models/store-fulfillment': class {},
  './sf-icon': 'svg',
})('src/app/admin/store-fulfillment/components/held-card-request-list.tsx');

const shippingFields = {
  requestId: 'request-1',
  storeOrderId: 'order-1',
  saleOrderCode: 'SO1',
  shippingChargeId: 'shipping-1',
  shippingAmount: 60,
  shippingStatus: 'awaiting_payment',
  createdAt: '2026-12-14T00:00:00.000Z',
  reason: 'past_trusted_time',
  providerCheckedAt: null,
  providerCheck: null,
  providerChargeId: null,
};
const orderRow = {
  ...shippingFields,
  shippingChargeId: null,
  shippingAmount: null,
  shippingStatus: null,
  scope: 'order',
  amount: 390,
  searchKey: 'order-1',
  orderStatus: 'expired',
  reason: 'order_not_payable',
};

test('D8: a row of an API before TASK-0446 reads as the shipping row it is', () => {
  const row = list.fromOlderApi(shippingFields);
  assert.equal(row.scope, 'shipping');
  assert.equal(row.amount, 60);
  assert.equal(row.searchKey, 'shipping-1');
  assert.equal(row.orderStatus, null);
  assert.match(list.closeHint(row), /ยอดเท่าค่าจัดส่ง/);
  // A row of this API is left as it came.
  assert.equal(list.fromOlderApi(orderRow), orderRow);
});

test('review F4: an order that no longer awaits payment never says a charge found needs no refund', () => {
  for (const orderStatus of ['paid', 'awaiting_review', 'cancelled']) {
    for (const reason of ['order_not_payable', 'past_trusted_time']) {
      const hint = list.closeHint({ ...orderRow, orderStatus, reason });
      assert.doesNotMatch(hint, /ไม่ต้องคืนเงิน/, `${orderStatus} ${reason}`);
      assert.match(hint, /ตัดเงินซ้ำ.*คืนเงินเต็มจำนวน/);
    }
  }
  // The order the customer can still re-reserve: a charge of its amount is linked.
  for (const orderStatus of ['expired', 'awaiting_payment']) {
    const hint = list.closeHint({ ...orderRow, orderStatus, reason: 'past_trusted_time' });
    assert.match(hint, /ถ้าพบ charge ยอด ฿390\.00 ไม่ต้องคืนเงิน/);
  }
});
