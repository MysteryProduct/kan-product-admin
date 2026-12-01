import { test } from 'node:test';
import assert from 'node:assert/strict';
import sourceLoader from './load-source.mjs';

// TASK-0336: the display rules of the sale-order pages and the two model calls they rely on.

const load = sourceLoader({
  '@/lib/status-tones': {
    SALE_ORDER_STATUS_TONE: { pending: 'warning', paid: 'success', cancelled: 'danger', returned: 'neutral' },
  },
});
const display = load('src/app/admin/sale-orders/lib/so-display.ts');

const order = (patch = {}) => ({
  sale_order_id: 'o1',
  sale_order_status: 'approved',
  sale_order_type: 'order',
  sale_order_subtotal: 1000,
  sale_order_total: 1000,
  sale_order_vat_amount: 0,
  saleOrderLists: [{ sale_order_list_id: 'l1', product_variant_id: 'v1', sale_order_list_qty: 5, returned_qty: 0, sale_order_list_price: 200 }],
  ...patch,
});

test('payment text and percent follow the net received amount', () => {
  assert.deepEqual(
    { ...display.paymentState(order(), 0), text: undefined },
    { percent: 0, paid: 0, due: 1000, total: 1000, text: undefined, tone: 'none' },
  );
  const part = display.paymentState(order({ sale_order_status: 'partial' }), 410);
  assert.equal(part.percent, 41);
  assert.equal(part.due, 590);
  assert.equal(part.tone, 'part');
  assert.match(part.text, /รับแล้ว 41%/);
  assert.equal(display.paymentState(order({ sale_order_status: 'paid' }), 1000).text, 'รับครบแล้ว');
});

test('a cancelled or pending order is never shown as awaiting money', () => {
  assert.equal(display.paymentState(order({ sale_order_status: 'cancelled' }), 0).text, 'ยกเลิกก่อนอนุมัติ');
  assert.equal(display.paymentState(order({ sale_order_status: 'pending' }), 0).text, 'ยังไม่เปิดรับชำระ');
});

test('the amount paid on the row is used when no receipt total is given, and never goes past 100%', () => {
  assert.equal(display.paymentState(order({ amount_paid: 250 })).percent, 25);
  assert.equal(display.paymentState(order({ amount_paid: 2500 })).percent, 100);
  assert.equal(display.paymentState(order({ amount_paid: undefined })).paid, 0);
});

test('a returned order owes nothing more than the goods it kept (review F3)', () => {
  // Paid 1000 in full, then 1 of 5 units (200) came back: the refund receipt leaves 800 received of 800 kept.
  const line = { sale_order_list_id: 'l1', product_variant_id: 'v1', sale_order_list_qty: 5, returned_qty: 1, sale_order_list_price: 200 };
  const paidThenReturned = display.paymentState(order({ sale_order_status: 'partially_returned', saleOrderLists: [line] }), 800);
  assert.deepEqual([paidThenReturned.due, paidThenReturned.total, paidThenReturned.percent, paidThenReturned.tone], [0, 800, 100, 'refund']);
  assert.equal(paidThenReturned.text, 'คืนสินค้า ฿200.00 · รับครบ');
  // Approved, 300 paid of 1000, then 4 of 5 units (800) came back: the API refunded only 100 (capped at 300),
  // so the row never claims an 800 refund (review F8).
  const fourBack = { ...line, returned_qty: 4 };
  const underPaid = display.paymentState(order({ sale_order_status: 'partially_returned', saleOrderLists: [fourBack] }), 200);
  assert.equal(underPaid.due, 0);
  assert.doesNotMatch(underPaid.text, /คืนเงิน/);
  // Approved with nothing paid, then the same return: 800 is still owed, and the refund was 0.
  const unpaidThenReturned = display.paymentState(order({ sale_order_status: 'partially_returned', saleOrderLists: [line] }), 0);
  assert.equal(unpaidThenReturned.due, 800);
  assert.match(unpaidThenReturned.text, /คืนสินค้า ฿200\.00 · ค้าง ฿800\.00/);
  // VAT added on top is returned too, as the API refunds it.
  assert.equal(display.returnedValue(order({ vat_type: 'exclude', vat_rate: 7, saleOrderLists: [line] })), 214);
});

test('before-VAT is the payable amount less the stored VAT', () => {
  const included = order({ sale_order_subtotal: 107, sale_order_vat_amount: 7 });
  assert.equal(display.beforeVat(included), 100);
  assert.equal(display.payable(included), 107);
});

test('commands follow the status and the type', () => {
  const { allows } = display;
  assert.ok(allows.approve(order({ sale_order_status: 'pending' })));
  assert.ok(!allows.approve(order({ sale_order_status: 'pending', sale_order_type: 'custom' })));
  assert.ok(allows.edit(order({ sale_order_status: 'pending' })));
  assert.ok(!allows.edit(order({ sale_order_status: 'approved' })));
  // TASK-0340: a store order is never edited, in any status, and the edit page says why.
  for (const status of ['pending', 'approved', 'paid', 'cancelled']) {
    assert.ok(!allows.edit(order({ sale_order_status: status, sale_order_type: 'store' })), status);
  }
  assert.match(display.editRefusal(order({ sale_order_status: 'pending', sale_order_type: 'store' })), /หน้าร้าน/);
  assert.match(display.editRefusal(order({ sale_order_status: 'approved' })), /รออนุมัติ/);
  assert.ok(allows.remove(order({ sale_order_status: 'pending' })));
  assert.ok(!allows.remove(order({ sale_order_status: 'pending', sale_order_type: 'store' })));
  // TASK-0341: an employee neither approves nor cancels a store order; a plain pending order keeps both.
  assert.ok(!allows.approve(order({ sale_order_status: 'pending', sale_order_type: 'store' })));
  assert.ok(!allows.cancel(order({ sale_order_status: 'pending', sale_order_type: 'store' })));
  assert.ok(allows.cancel(order({ sale_order_status: 'pending' })));
  assert.ok(allows.pay(order({ sale_order_status: 'partial' })));
  assert.ok(!allows.pay(order({ sale_order_status: 'paid' })));
  assert.ok(!allows.pay(order({ sale_order_status: 'approved', sale_order_type: 'custom' })));
});

test('return is offered only while something is left to return, and never for store or custom orders', () => {
  const { allows } = display;
  assert.ok(allows.return(order({ sale_order_status: 'paid' })));
  assert.ok(allows.return(order({ sale_order_status: 'partially_returned' })));
  assert.ok(!allows.return(order({ sale_order_status: 'pending' })));
  assert.ok(!allows.return(order({ sale_order_status: 'paid', sale_order_type: 'store' })));
  const done = order({ sale_order_status: 'paid', saleOrderLists: [{ sale_order_list_id: 'l1', product_variant_id: 'v1', sale_order_list_qty: 5, returned_qty: 5 }] });
  assert.ok(!allows.return(done));
  assert.equal(display.returnableQty({ product_variant_id: 'v1', sale_order_list_qty: 5, returned_qty: 2 }), 3);
  // A line sold from a job order's ready-to-sell goods has no stock to go back to.
  const fromJob = order({ sale_order_status: 'paid', saleOrderLists: [{ sale_order_list_id: 'l1', fetch_sale_order_id: 'f1', sale_order_list_qty: 5, returned_qty: 0 }] });
  assert.ok(!allows.return(fromJob));
});

test('a line shows its size and colour, or nothing', () => {
  assert.equal(display.variantText({ productVariant: { size: { size_name: 'M' }, color: { color_name: 'ดำ' } } }), 'ขนาด M · สีดำ');
  assert.equal(display.variantText({ productVariant: null }), '');
});

test('TASK-0383 D2: every Custom request status stands at one of the five steps', () => {
  const expected = {
    awaiting_deposit: 0,
    awaiting_line_files: 1,
    reviewing: 1,
    needs_changes: 1,
    approved_for_production: 2,
    in_production: 2,
    produced: 3,
    awaiting_balance: 3,
    ready_to_ship: 4,
    shipped: 5,
  };
  for (const [status, step] of Object.entries(expected)) assert.equal(display.customStep(status), step, status);
  assert.equal(display.CUSTOM_STEPS.length, 5);
  // Every step done once shipped; no step for a cancelled, unknown or missing status.
  for (const status of ['cancelled', 'unknown', 'constructor', '', null, undefined]) assert.equal(display.customStep(status), null, String(status));
});

test('money keeps two decimals and the baht sign', () => {
  assert.equal(display.formatBaht(48500), '฿48,500.00');
  assert.equal(display.formatMoney(Number.NaN), '0.00');
});

const modelWith = (get) => {
  const calls = [];
  const loadModel = sourceLoader({
    '@/lib/axios': {
      get: async (url, config) => {
        calls.push({ url, params: config?.params });
        return { data: get(url) };
      },
    },
  });
  const Model = loadModel('src/models/sale-order.ts').default;
  return { model: new Model(), calls };
};

test('the list call sends the status filter as the JSON the API reads, and the Bangkok days', async () => {
  const { model, calls } = modelWith(() => ({ data: [], meta: { total: 0 } }));
  await model.getSaleOrders(2, 10, 'SO', 'create_date', 'DESC', 'store', { statuses: ['partially_returned', 'returned'], dateStart: '2026-11-01', dateEnd: '2026-11-03' });
  const { params } = calls[0];
  assert.equal(params.filters, JSON.stringify({ sale_order_status: ['partially_returned', 'returned'] }));
  assert.equal(params.date_start, '2026-11-01');
  assert.equal(params.date_end, '2026-11-03');
  assert.equal(params.type, 'store');
  await model.getSaleOrders(1, 10);
  assert.ok(!('filters' in calls[1].params) && !('date_start' in calls[1].params), 'nothing new is sent without a filter');
});

test('the ready-to-sell list gets the meta the API leaves out', async () => {
  const { model } = modelWith(() => ({ data: [{ fetch_sale_order_id: 'f1' }], total: 17, page: 2, limit: 8, totalPages: 3 }));
  const response = await model.getFetchSaleOrders(2, 8);
  // The module runs in its own vm context, so compare the values, not the objects.
  assert.equal(JSON.stringify(response.meta), JSON.stringify({ total: 17, page: 2, last_page: 3, limit: 8 }));
  const { model: other } = modelWith(() => ({ data: [], meta: { total: 4, page: 1, last_page: 1, limit: 10 } }));
  assert.equal((await other.getFetchSaleOrders()).meta.total, 4);
});

// AC2: the body for the same input equals what the old insert/update dialogs built (2 lines x 3 VAT types).
test('the save body has the old keys and the old VAT figures for every VAT type', () => {
  const { buildSaleOrderBody } = load('src/app/admin/sale-orders/lib/so-body.ts');
  const { calculateVatSummary } = load('src/lib/vat.ts');
  const lines = [
    { fetch_sale_order_id: 'f1', product_name: 'แก้วเก็บความเย็น', qty: 3, price: 189, cost: 90, job_order_id: 'j1' },
    { fetch_sale_order_id: 'f2', product_name: 'ป้ายชื่อ', qty: 2, price: 250.5, cost: 100, job_order_id: 'j2' },
  ];
  for (const vatType of ['none', 'include', 'exclude']) {
    for (const shippingFee of [0, 60]) {
      const body = buildSaleOrderBody({ name: ' ใบทดสอบ ', detail: 'd', address: 'a', type: 'order', vatType }, lines, shippingFee, 7);
      // The old dialogs: items qty x price, plus the stored shipping fee on update (TASK-0038).
      const old = calculateVatSummary(3 * 189 + 2 * 250.5 + shippingFee, vatType, 7);
      assert.deepEqual(Object.keys(body), [
        'sale_order_name', 'sale_order_detail', 'shipping_address_name', 'sale_order_type', 'vat_type',
        'sale_order_subtotal', 'sale_order_vat_amount', 'sale_order_total', 'saleOrderLists',
      ]);
      assert.equal(body.sale_order_name, 'ใบทดสอบ');
      assert.deepEqual([body.sale_order_subtotal, body.sale_order_vat_amount, body.sale_order_total], [old.subtotal, old.vatAmount, old.total], `${vatType} + ${shippingFee}`);
      assert.deepEqual({ ...body.saleOrderLists[1] }, {
        sale_order_list_id: undefined, fetch_sale_order_id: 'f2', product_name: 'ป้ายชื่อ', sale_order_list_qty: 2, sale_order_list_price: 250.5,
        sale_order_list_total: 501, sale_order_list_cost: 100, job_order_id: 'j2',
      });
    }
  }
  // A line typed by hand has no ready-to-sell id; the key stays out of the JSON as before.
  const free = buildSaleOrderBody({ name: 'x', detail: '', address: '', type: 'order', vatType: 'none' }, [{ ...lines[0], fetch_sale_order_id: '' }], 0, 7);
  assert.equal(free.saleOrderLists[0].fetch_sale_order_id, undefined);
});

test('an edited order sends the id of each saved line, and a ready-to-sell line sends none (TASK-0339)', () => {
  const form = sourceLoader(
    {
      'js-cookie': { get: () => null },
      '@/lib/axios': {},
      '@/models/sale-order': class {},
      '@/hooks/useVatRate': () => 7,
    },
    { crypto: globalThis.crypto },
  )('src/app/admin/sale-orders/hooks/useSaleOrderForm.ts');
  const { buildSaleOrderBody } = load('src/app/admin/sale-orders/lib/so-body.ts');
  const saved = form.linesFromOrder({
    saleOrderLists: [
      { sale_order_list_id: 'l1', product_variant_id: 'v1', product_name: 'แก้ว', sale_order_list_qty: 2, sale_order_list_price: 100 },
    ],
  });
  const ready = form.lineFromReady({
    fetch_sale_order_id: 'f1', job_order_id: 'j1', fetch_sale_order_name: 'ป้าย', fetch_sale_order_qty: 1, fetch_sale_order_price: 50,
  });
  const body = buildSaleOrderBody(
    { name: 'x', detail: '', address: '', type: 'store', vatType: 'include' },
    [...saved, ready].map((line) => ({
      sale_order_list_id: line.sale_order_list_id,
      fetch_sale_order_id: line.fetch_sale_order_id,
      product_name: line.product_name,
      qty: Number(line.qty),
      price: Number(line.price),
      cost: line.cost,
      job_order_id: line.job_order_id,
    })),
    0,
    7,
  );
  const sent = JSON.parse(JSON.stringify(body)).saleOrderLists;
  assert.equal(sent[0].sale_order_list_id, 'l1');
  assert.equal('sale_order_list_id' in sent[1], false);
  // The variant is the API's to keep; the form never sends one.
  assert.equal(sent.some((line) => 'product_variant_id' in line), false);
});

// --- TASK-0383 review F11: the detail page's own wiring ----------------------
// The page is called as a function with its children replaced by names, the way custom-cancellation-ui does
// it; nothing is drawn, so layout, focus and the fold's real toggling are not what these tests show.

const jsxNode = (type, props, key) => ({ type, props, key });
function nodes(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const child of node) nodes(child, out);
    return out;
  }
  out.push(node);
  nodes(node.props?.children, out);
  return out;
}
function words(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node !== 'object') return String(node);
  if (Array.isArray(node)) return node.map(words).join('');
  return words(node.props?.children);
}
const nodesOf = (tree, type) => nodes(tree).filter((node) => node.type === type);
const byClass = (tree, name) =>
  nodes(tree).filter((node) => typeof node.props?.className === 'string' && node.props.className.split(' ').includes(name));

// useState slot of the receipts list, in the order the page declares its state.
const RECEIPTS_SLOT = 2;
const EVERY_DETAIL = ['sale_orders:reject', 'payment_receipts:add', 'payment_receipts:view', 'sale_orders:approve'];

function detailPage(patch = {}, { permissions = EVERY_DETAIL, phone = false, receipts } = {}) {
  const slots = receipts ? { [RECEIPTS_SLOT]: receipts } : {};
  let at = 0;
  const changes = [];
  const page = sourceLoader({
    react: {
      useCallback: (fn) => fn,
      useEffect: () => {},
      useMemo: (fn) => fn(),
      useState(initial) {
        const slot = at++;
        if (!(slot in slots)) slots[slot] = typeof initial === 'function' ? initial() : initial;
        return [
          slots[slot],
          (next) => {
            slots[slot] = typeof next === 'function' ? next(slots[slot]) : next;
          },
        ];
      },
    },
    'react/jsx-runtime': { jsx: jsxNode, jsxs: jsxNode, Fragment: 'fragment' },
    'next/link': 'a',
    'next/navigation': { usePathname: () => '/admin/sale-orders/so-1', useRouter: () => ({ push() {}, replace() {} }) },
    '@/hooks/useMediaQuery': { useIsPhone: () => phone },
    '@/models/payment-receipt': class {
      getPaymentReceiptsBySaleOrder() {
        return new Promise(() => {});
      }
    },
    '@/hooks/usePermissions': {
      usePermissions: () => ({ can: (menu, action = 'view') => permissions.includes(`${menu}:${action}`) }),
    },
    '@/lib/page-crumb': { usePageCrumb() {} },
    '@/lib/date-format': { formatThaiDate: (value) => `วันที่ ${value}` },
    '@/lib/status-tones': { SALE_ORDER_STATUS_TONE: {} },
    '@/lib/vat': { VAT_TYPE_LABELS: { none: 'ไม่มี VAT' } },
    '@/components/DocumentCode': 'code',
    '@/components/RowMenu': 'menu',
    '@/components/StatusBadge': 'badge',
    '@/components/Toast': { useToast: () => () => {} },
    '@/components/document-history/DocumentHistoryPanel': 'history',
    '@/components/document-history/history-entry': { actionStyle: (action) => ({ label: action }) },
    '@/components/LoadErrorBanner': { loadErrorText: () => '' },
    '../hooks/useOrderActions': { useOrderActions: () => ({ request() {}, busy: null, dialogs: null }) },
    './custom-cancellation': 'cancellation',
    './custom-payment': 'payment',
    './return-dialog': 'return',
  })('src/app/admin/sale-orders/components/so-detail.tsx').default;
  const saleOrder = order({
    sale_order_id: 'so-1',
    sale_order_code: 'SO1',
    sale_order_name: 'แก้วสกรีน',
    sale_order_type: 'custom',
    saleOrderLists: [{ sale_order_list_id: 'l1', product_name: 'แก้วสกรีนโลโก้', sale_order_list_qty: 5, returned_qty: 0, sale_order_list_price: 60 }],
    ...patch,
  });
  const draw = () => {
    at = 0;
    return page({ saleOrder, onChanged: () => changes.push('order') });
  };
  return { draw, changes };
}
const only = (tree, type) => nodesOf(tree, type)[0];
const SLOT_EL = { id: 'slot' };
const menuLabels = (tree) => nodesOf(tree, 'menu').map((menu) => menu.props.items.map((item) => item.label));
const REQUEST_FOR_CUSTOMER = 'บันทึกคำขอยกเลิกแทนลูกค้า';

test('TASK-0383 F1: a payment saved on the page reads the cancellation again, with the history and the order', () => {
  const ui = detailPage();
  let tree = ui.draw();
  assert.equal(only(tree, 'cancellation').props.refresh, 0);
  const historyKey = only(tree, 'history').key;
  only(tree, 'payment').props.onSuccess();
  tree = ui.draw();
  assert.equal(only(tree, 'cancellation').props.refresh, 1);
  assert.notEqual(only(tree, 'history').key, historyKey);
  assert.deepEqual(ui.changes, ['order']);
});

test('TASK-0383 Q1: the payment gets the top card only once the cancellation is known to need nothing first', () => {
  const ui = detailPage();
  let tree = ui.draw();
  byClass(tree, 'ka-so-slot')[0].props.ref(SLOT_EL);
  tree = ui.draw();
  // Not read yet: the card waits, so a payment form never shows before a decision that comes first.
  assert.equal(only(tree, 'payment').props.actionSlot, null);
  assert.equal(only(tree, 'cancellation').props.actionSlot, SLOT_EL);

  only(tree, 'cancellation').props.onState({ pending: true, refundDue: false, canRequest: false });
  tree = ui.draw();
  assert.equal(only(tree, 'payment').props.actionSlot, null);
  assert.equal(only(tree, 'payment').props.held, true);
  assert.ok(nodesOf(tree, 'badge').some((badge) => words(badge) === 'มีคำขอยกเลิกรอพิจารณา'));

  only(tree, 'cancellation').props.onState({ pending: false, refundDue: true, canRequest: false });
  tree = ui.draw();
  assert.equal(only(tree, 'payment').props.actionSlot, null);
  assert.equal(only(tree, 'payment').props.held, false);

  only(tree, 'cancellation').props.onState({ pending: false, refundDue: false, canRequest: true });
  tree = ui.draw();
  assert.equal(only(tree, 'payment').props.actionSlot, SLOT_EL);

  // A cancellation that could not be read does not keep the payment out of the card.
  only(tree, 'cancellation').props.onState(null);
  tree = ui.draw();
  assert.equal(only(tree, 'payment').props.actionSlot, SLOT_EL);
});

test('TASK-0383 Q1: without the reject permission nothing is waited for', () => {
  const ui = detailPage({}, { permissions: ['payment_receipts:add', 'sale_orders:approve'] });
  let tree = ui.draw();
  byClass(tree, 'ka-so-slot')[0].props.ref(SLOT_EL);
  tree = ui.draw();
  assert.equal(only(tree, 'payment').props.actionSlot, SLOT_EL);
  assert.equal(only(tree, 'payment').props.held, false);
});

test('TASK-0383 Q2/D7: the ⋯ menu files a request for the customer only for someone who may cancel, once one may be filed', () => {
  const ui = detailPage();
  let tree = ui.draw();
  assert.ok(!menuLabels(tree).flat().includes(REQUEST_FOR_CUSTOMER));
  only(tree, 'cancellation').props.onState({ pending: false, refundDue: false, canRequest: true });
  tree = ui.draw();
  const item = only(tree, 'menu').props.items.find((entry) => entry.label === REQUEST_FOR_CUSTOMER);
  assert.ok(item);
  item.onSelect();
  tree = ui.draw();
  assert.equal(only(tree, 'cancellation').props.openRequest, 1);

  // The cancellation block draws nothing without the permission, so it never reports a request may be filed.
  const without = detailPage({}, { permissions: ['payment_receipts:add', 'sale_orders:approve'] });
  tree = without.draw();
  only(tree, 'cancellation').props.onState({ pending: false, refundDue: false, canRequest: true });
  assert.ok(!menuLabels(without.draw()).flat().includes(REQUEST_FOR_CUSTOMER));
});

test('TASK-0383 Q3: a Custom order has no bottom bar and keeps print in the header ⋯; an ordinary order with a main button keeps the bar', () => {
  const custom = detailPage().draw();
  assert.equal(byClass(custom, 'ka-so-bar').length, 0);
  assert.ok(menuLabels(custom).some((labels) => labels[0] === 'พิมพ์'));

  const ordinary = detailPage({ sale_order_type: 'order', sale_order_status: 'partial' }, { permissions: ['payment_receipts:add'] }).draw();
  const bar = byClass(ordinary, 'ka-so-bar')[0];
  assert.ok(bar);
  assert.match(words(bar), /รับชำระ/);
  assert.equal(nodesOf(ordinary, 'payment').length, 0);
});

test('TASK-0383 R7/R9: the bottom cards are open on a wide screen and folded on a phone, with one Custom block of each kind', () => {
  const wide = detailPage().draw();
  const folded = detailPage({}, { phone: true }).draw();
  assert.deepEqual(nodesOf(wide, 'details').map((node) => node.props.open), [true, true, true]);
  assert.deepEqual(nodesOf(folded, 'details').map((node) => node.props.open), [false, false, false]);
  for (const tree of [wide, folded]) {
    assert.equal(nodesOf(tree, 'payment').length, 1);
    assert.equal(nodesOf(tree, 'cancellation').length, 1);
  }
});

test('TASK-0383 F6: a Custom order that received only its deposit says so; a fuller payment shows the receipts total', () => {
  const fact = (tree) => {
    const row = nodes(tree).find((node) => node.type === 'div' && words(node).startsWith('รับชำระแล้ว'));
    return row && words(row).replace('รับชำระแล้ว', '');
  };
  const deposit = { status: 'in_production', depositRequired: 60, depositPaid: true, outstanding: 240 };
  const ui = detailPage({}, { receipts: [{ payment_receipt_id: 'r1', amount_paid: 60 }] });
  let tree = ui.draw();
  only(tree, 'payment').props.onInfo(deposit);
  assert.equal(fact(ui.draw()), '฿60.00 (มัดจำ)');

  const more = detailPage({}, { receipts: [{ payment_receipt_id: 'r1', amount_paid: 60 }, { payment_receipt_id: 'r2', amount_paid: 100 }] });
  tree = more.draw();
  only(tree, 'payment').props.onInfo({ ...deposit, status: 'awaiting_balance', outstanding: 140 });
  assert.equal(fact(more.draw()), '฿160.00');

  // Without the receipts, the deposit alone is said only before the balance step.
  const blind = detailPage({}, { permissions: ['sale_orders:reject'] });
  tree = blind.draw();
  only(tree, 'payment').props.onInfo(deposit);
  assert.equal(fact(blind.draw()), '฿60.00 (มัดจำ)');
  only(tree, 'payment').props.onInfo({ ...deposit, status: 'awaiting_balance' });
  assert.equal(fact(blind.draw()), undefined);
});

test('TASK-0383 R2: a Custom order names its request in the created line once the request is read', () => {
  const ui = detailPage();
  let tree = ui.draw();
  const created = (node) => words(byClass(node, 'ka-so-cap')[0]);
  assert.doesNotMatch(created(tree), /คำขอ/);
  only(tree, 'payment').props.onInfo({ code: 'CU256911260003', status: 'in_production', depositRequired: 60, depositPaid: true, outstanding: 240 });
  tree = ui.draw();
  assert.match(created(tree), / · คำขอ CU256911260003$/);
});
