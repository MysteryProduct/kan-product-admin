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
  './mismatch-refund-dialog': 'dialog',
  './mismatch-close-dialog': 'dialog',
  './closed-mismatch-list': 'div',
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

test('TASK-0489: a request listed because the shop takes no cards says so, not that it is past 6 hours', () => {
  const badge = (reason) => list.reasonBadge({ ...orderRow, orderStatus: 'awaiting_payment', reason }).props.children;
  assert.equal(badge('card_payments_off'), 'ร้านปิดรับบัตร');
  assert.equal(badge('past_trusted_time'), 'ค้างเกิน 6 ชม.');
});

test('TASK-0489: closing never promises a card payment, and an order still waiting is paid again, not re-reserved', () => {
  const shipping = list.fromOlderApi({ ...shippingFields, reason: 'card_payments_off' });
  const waiting = { ...orderRow, orderStatus: 'awaiting_payment', reason: 'card_payments_off' };
  for (const say of [list.afterClose, list.closedText]) {
    assert.match(say(shipping), /ลูกค้าชำระค่าจัดส่งใหม่ได้/);
    assert.match(say(waiting), /ลูกค้าชำระใหม่ได้/);
    assert.match(say(orderRow), /กันสินค้าใหม่ได้/);
    for (const row of [shipping, waiting, orderRow]) assert.doesNotMatch(say(row), /ด้วยบัตรใหม่/);
  }
});

test('TASK-0492: a payment of another amount says what was taken and how the row closes, by its method', () => {
  const row = { method: 'promptpay', chargedAmount: 500 };
  assert.equal(list.mismatchTaken(row), 'จ่ายด้วยพร้อมเพย์ ฿500.00');
  assert.match(list.mismatchNext(row), /โอนคืนลูกค้า แล้วบันทึกที่นี่/);
  const card = { method: 'card', chargedAmount: null };
  assert.equal(list.mismatchTaken(card), 'จ่ายด้วยบัตร ยอดอื่น');
  assert.match(list.mismatchNext(card), /คืนครบใน Omise แล้วระบบปิดให้เอง/);
  // An API before TASK-0493 sends no `kind`.
  for (const old of [row, card, { ...row, kind: 'amount' }]) assert.equal(list.mismatchReason(old), 'ยอดไม่ตรง');
});

test('TASK-0493: money for a deleted order says so, and closes by the same rules', () => {
  const row = { kind: 'order_purged', method: 'promptpay', chargedAmount: 160.5 };
  assert.equal(list.mismatchReason(row), 'คำสั่งซื้อถูกลบแล้ว');
  assert.equal(list.mismatchTaken(row), 'จ่ายด้วยพร้อมเพย์ ฿160.50');
  assert.match(list.mismatchNext(row), /โอนคืนลูกค้า แล้วบันทึกที่นี่/);
  assert.match(list.mismatchNext({ ...row, method: 'card', shopReturns: false }), /คืนครบใน Omise แล้วระบบปิดให้เอง/);
  assert.match(list.mismatchNext({ ...row, method: 'card', shopReturns: true }), /โอนคืนลูกค้าแทน/);
});

test('TASK-0486: a second payment of an order already paid is called that; a row of an older API is another amount', () => {
  const row = { method: 'promptpay', chargedAmount: 540, kind: 'duplicate' };
  assert.equal(list.mismatchTaken(row), 'จ่ายด้วยพร้อมเพย์ ฿540.00 ซ้ำกับที่ชำระแล้ว');
  assert.equal(list.mismatchTaken({ ...row, chargedAmount: null }), 'จ่ายด้วยพร้อมเพย์ ซ้ำกับที่ชำระแล้ว');
  assert.equal(list.mismatchReason(row), 'ตัดเงินซ้ำ');
  for (const kind of ['amount', undefined]) {
    assert.equal(list.mismatchReason({ ...row, kind }), 'ยอดไม่ตรง');
    assert.equal(list.mismatchTaken({ ...row, kind }), 'จ่ายด้วยพร้อมเพย์ ฿540.00');
  }
});

test('TASK-0498: staff return a card payment themselves only once Omise no longer can, and an older API is read as before', () => {
  const card = { method: 'card', chargedAmount: 980 };
  assert.equal(list.shopReturns({ ...card, shopReturns: false }), false);
  assert.match(list.mismatchNext({ ...card, shopReturns: false }), /คืนครบใน Omise แล้วระบบปิดให้เอง/);
  assert.equal(list.shopReturns({ ...card, shopReturns: true }), true);
  assert.match(list.mismatchNext({ ...card, shopReturns: true }), /เกิน 365 วัน .* โอนคืนลูกค้าแทน/);
  assert.equal(list.shopReturns(card), false);
  assert.equal(list.shopReturns({ method: 'promptpay', chargedAmount: 500 }), true);
});
