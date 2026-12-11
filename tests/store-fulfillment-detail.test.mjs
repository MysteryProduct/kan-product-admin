import { test } from 'node:test';
import assert from 'node:assert/strict';
import sourceLoader from './load-source.mjs';

// TASK-0388: the store order view in one column. The page's decisions live in
// store-fulfillment/lib/sf-display.ts (R12); the components are called as
// functions, the way custom-fulfillment-ui.test.mjs does it, so nothing is
// drawn: layout and real focus are measured in the browser (A1-A11).

const jsx = (type, props) => ({ type, props });
const jsxRuntime = { jsx, jsxs: jsx, Fragment: 'fragment' };
const plain = (value) => JSON.parse(JSON.stringify(value));

function elements(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const child of node) elements(child, out);
    return out;
  }
  out.push(node);
  for (const key of ['footer', 'title', 'meta', 'children']) elements(node.props?.[key], out);
  return out;
}
/** Calls the view's own small function components (Fact, StepBars, LineMeter); mocked ones stay strings. */
function expand(node) {
  if (!node || typeof node !== 'object') return node;
  if (Array.isArray(node)) return node.map(expand);
  if (typeof node.type === 'function') return expand(node.type(node.props));
  const props = { ...node.props };
  for (const key of ['children', 'footer', 'title', 'meta']) if (key in props) props[key] = expand(props[key]);
  return { type: node.type, props };
}
function text(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node !== 'object') return String(node);
  if (Array.isArray(node)) return node.map(text).join('');
  return text(node.props?.children);
}

const display = sourceLoader()('src/app/admin/store-fulfillment/lib/sf-display.ts');
const { storeOrderSteps } = sourceLoader()('src/lib/store-order-steps.ts');

const line = (purchasedQty, shippedQty) => ({
  saleOrderListId: `line-${purchasedQty}-${shippedQty}`,
  productName: 'แก้วน้ำ',
  purchasedQty,
  shippedQty,
  remainingUnshipped: purchasedQty - shippedQty,
});
const parcel = (status, quantity = 1, id = status) => ({ parcelId: id, status, items: [{ quantity }] });
const pickupOf = (status) => ({
  status,
  readyAt: null,
  dueAt: null,
  holdUntil: null,
  secondAppointmentAt: null,
  secondAppointmentNote: null,
  pickedUpAt: null,
  recipientName: null,
  contactLog: [],
});
const orderOf = (set = {}) => ({
  status: 'paid',
  fulfillmentMethod: 'delivery',
  cancellation: null,
  pickup: null,
  items: [line(3, 1)],
  parcels: [parcel('preparing')],
  ...set,
});
const ALL = { canAdd: true, canEdit: true };
const NONE = { canAdd: false, canEdit: false };

// --- R12 / D6: which work box -------------------------------------------------

const PICKUP_STATUSES = ['awaiting_ready', 'ready', 'rescheduled', 'overdue', 'pending_review', 'picked_up'];

/** D6 written out on its own, so the test does not copy the code it checks. */
function expectedWork({ method, status, pickup, cancellation, can }) {
  if (cancellation === 'pending') return 'cancel';
  if (cancellation === 'approved') return 'refund';
  if (status === 'awaiting_review') return can.canEdit ? 'late' : null;
  if (status !== 'paid') return null;
  if (method === 'delivery') return 'delivery';
  if (method !== 'pickup' || !pickup || !can.canEdit) return null;
  if (pickup === 'awaiting_ready') return 'pickup-ready';
  if (['ready', 'rescheduled', 'overdue', 'pending_review'].includes(pickup)) return 'pickup-handover';
  return null;
}

test('D6: the work box for every method, order status, pickup status, cancellation and permission', () => {
  let cases = 0;
  for (const method of ['delivery', 'pickup', 'courier?']) {
    for (const status of ['paid', 'awaiting_payment', 'awaiting_review', 'expired', 'mystery']) {
      for (const pickup of [null, ...PICKUP_STATUSES, 'lost?']) {
        for (const cancellation of [null, 'pending', 'approved', 'rejected', 'odd?']) {
          for (const can of [ALL, NONE, { canAdd: true, canEdit: false }, { canAdd: false, canEdit: true }]) {
            const order = orderOf({
              fulfillmentMethod: method,
              status,
              pickup: pickup && pickupOf(pickup),
              cancellation: cancellation && { status: cancellation },
            });
            assert.equal(
              display.workKind(order, can),
              expectedWork({ method, status, pickup, cancellation, can }),
              JSON.stringify({ method, status, pickup, cancellation, can }),
            );
            cases += 1;
          }
        }
      }
    }
  }
  assert.equal(cases, 3 * 5 * 8 * 5 * 4);
  // The named cases of D6, spelled out.
  assert.equal(display.workKind(orderOf({ status: 'awaiting_payment' }), ALL), null, 'D6 ข');
  assert.equal(display.workKind(orderOf(), NONE), 'delivery', 'D6 ก: shown without add, the button is left out');
  const pickup = (status, set = {}) => orderOf({ fulfillmentMethod: 'pickup', pickup: pickupOf(status), ...set });
  assert.equal(display.workKind(pickup('awaiting_ready'), ALL), 'pickup-ready', 'D6 ค');
  assert.equal(display.workKind(pickup('ready'), { canAdd: true, canEdit: false }), null, 'D6 ค: no edit');
  assert.equal(display.workKind(pickup('ready', { status: 'awaiting_payment' }), ALL), null, 'D6 ค: not paid');
  assert.equal(display.workKind(pickup('picked_up'), ALL), null, 'D6 ค: collected');
  assert.equal(display.workKind(orderOf({ cancellation: { status: 'pending' } }), NONE), 'cancel', 'D6 ง');
  assert.equal(display.workKind(orderOf({ fulfillmentMethod: 'pickup', pickup: null }), ALL), null);
});

test('D6 จ: a pending or approved request sits in the work box, a rejected one in the bottom row', () => {
  assert.equal(display.cancellationPlace(null), null);
  assert.equal(display.cancellationPlace(undefined), null);
  assert.equal(display.cancellationPlace({ status: 'pending' }), 'work');
  assert.equal(display.cancellationPlace({ status: 'approved' }), 'work');
  assert.equal(display.cancellationPlace({ status: 'rejected' }), 'bottom');
  assert.equal(display.cancellationPlace({ status: 'later?' }), 'bottom', 'an unknown status is still shown');
});

// --- R3 / D5: progress, heading and steps --------------------------------------

test('R3: the delivery box counts what is recorded and never divides by zero', () => {
  assert.deepEqual(plain(display.deliveryProgress(orderOf({ items: [line(2, 2), line(3, 0)], parcels: [parcel('shipped', 2), parcel('voided', 1, 'v')] }))), {
    purchased: 5,
    recorded: 2,
    remaining: 3,
    percent: 40,
    parcels: 1,
  });
  assert.equal(display.deliveryProgress(orderOf({ items: [line(3, 1)] })).percent, 33);
  assert.deepEqual(plain(display.deliveryProgress(orderOf({ items: [], parcels: [] }))), {
    purchased: 0,
    recorded: 0,
    remaining: 0,
    percent: 0,
    parcels: 0,
  });
  assert.equal(display.deliveryProgress(orderOf({ items: [line(0, 0)], parcels: [] })).percent, 0);
});

test('D6 ก: the delivery box heading follows what is left to do', () => {
  assert.equal(display.deliveryWorkTitle(orderOf({ items: [line(3, 1)] })), 'รอลงพัสดุ');
  assert.equal(
    display.deliveryWorkTitle(orderOf({ items: [line(2, 2)], parcels: [parcel('shipped', 1), parcel('preparing', 1, 'p')] })),
    'ลงพัสดุครบแล้ว รอยืนยันจัดส่ง',
  );
  assert.equal(
    display.deliveryWorkTitle(orderOf({ items: [line(2, 2)], parcels: [parcel('shipped', 2), parcel('voided', 2, 'v')] })),
    'จัดส่งครบแล้ว',
  );
});

test('D5: recording is the step in hand until every unit is in a parcel; the phone names it', () => {
  const partly = storeOrderSteps(orderOf({ items: [line(5, 2)], parcels: [parcel('shipped', 2)] }));
  assert.deepEqual(plain(partly).map((step) => step.state), ['done', 'now', 'idle']);
  assert.equal(partly[1].sub, '2/5 ชิ้น');
  assert.equal(display.currentStepLine(partly), 'ขั้นที่ 2 จาก 3 · บันทึกพัสดุ');

  const recorded = storeOrderSteps(orderOf({ items: [line(2, 2)], parcels: [parcel('preparing', 2)] }));
  assert.deepEqual(plain(recorded).map((step) => step.state), ['done', 'done', 'now']);
  assert.equal(display.currentStepLine(recorded), 'ขั้นที่ 3 จาก 3 · จัดส่งครบ');

  const sent = storeOrderSteps(orderOf({ items: [line(2, 2)], parcels: [parcel('shipped', 2)] }));
  assert.deepEqual(plain(sent).map((step) => step.state), ['done', 'done', 'done']);
  assert.equal(display.currentStepLine(sent), 'ขั้นที่ 3 จาก 3 · จัดส่งครบ');

  const unpaid = storeOrderSteps(orderOf({ status: 'awaiting_payment' }));
  assert.equal(display.currentStepLine(unpaid), 'ขั้นที่ 1 จาก 3 · ชำระเงิน');
  assert.equal(display.currentStepLine([]), '');
});

// --- R5 / D7 / D9 ---------------------------------------------------------------

test('R5: the hold and what rejecting frees are worded by how the order leaves the shop', () => {
  assert.deepEqual(plain(display.holdText('delivery')), {
    held: 'ระหว่างรอ การบันทึกพัสดุถูกพักไว้',
    ifRejected: 'ถ้าไม่อนุมัติ การพักส่งจะถูกปลด และบันทึกพัสดุต่อได้',
  });
  assert.deepEqual(plain(display.holdText('pickup')), {
    held: 'ระหว่างรอ การส่งมอบถูกพักไว้',
    ifRejected: 'ถ้าไม่อนุมัติ การพักส่งจะถูกปลด และส่งมอบต่อได้',
  });
});

test('D7: only dispatch of a prepared or held parcel is held while a request is pending', () => {
  for (const status of ['preparing', 'held']) {
    assert.equal(display.parcelDispatchHeld('pending', status), true, status);
  }
  for (const status of ['shipped', 'returned', 'voided']) {
    assert.equal(display.parcelDispatchHeld('pending', status), false, status);
  }
  for (const cancellation of [null, undefined, 'approved', 'rejected']) {
    assert.equal(display.parcelDispatchHeld(cancellation, 'preparing'), false, String(cancellation));
  }
});

test('D9: the refund an approval makes, worded by channel, from refundPreview', () => {
  const gateway = display.refundCopy({ order: { amount: 1250, channel: 'gateway' }, shipping: [], total: 1250 });
  assert.equal(gateway.ifApproved, 'ยกเลิกทั้งคำสั่งซื้อ และคืนเงินเต็มจำนวนผ่านผู้ให้บริการชำระเงิน');
  assert.equal(gateway.total, '฿1,250.00');
  assert.equal(gateway.split, null);
  assert.equal(gateway.confirmLine, 'คืนเงินเต็มจำนวน ฿1,250.00 ผ่านผู้ให้บริการชำระเงิน');

  const manual = display.refundCopy({ order: { amount: 300, channel: 'manual_transfer' }, shipping: [], total: 300 });
  assert.equal(manual.ifApproved, 'ยกเลิกทั้งคำสั่งซื้อ และร้านต้องโอนคืนเต็มจำนวนเข้าบัญชีลูกค้า');
  assert.equal(manual.confirmLine, 'คืนเงินเต็มจำนวน ฿300.00 โดยร้านโอนคืน');

  const mixed = display.refundCopy({
    order: { amount: 500, channel: 'gateway' },
    shipping: [{ amount: 50, channel: 'manual_transfer' }],
    total: 550,
  });
  assert.equal(mixed.ifApproved, 'ยกเลิกทั้งคำสั่งซื้อ และคืนเงินเต็มจำนวน ส่วนที่ชำระด้วยพร้อมเพย์ร้านต้องโอนคืน');
  assert.equal(mixed.confirmLine, 'คืนเงินเต็มจำนวน ฿550.00 ตามช่องทางที่ชำระ');
  assert.deepEqual(plain(mixed.split), { order: '฿500.00', shipping: '฿50.00' });

  const twoShipping = display.refundCopy({
    order: { amount: 400, channel: 'gateway' },
    shipping: [
      { amount: 50, channel: 'gateway' },
      { amount: 70.5, channel: 'gateway' },
    ],
    total: 520.5,
  });
  assert.equal(twoShipping.ifApproved, 'ยกเลิกทั้งคำสั่งซื้อ และคืนเงินเต็มจำนวนผ่านผู้ให้บริการชำระเงิน');
  assert.deepEqual(plain(twoShipping.split), { order: '฿400.00', shipping: '฿120.50' });

  // Nothing left of the order's own payment: the channel comes from what is owed.
  const shippingOnly = display.refundCopy({
    order: { amount: 0, channel: 'gateway' },
    shipping: [{ amount: 50, channel: 'manual_transfer' }],
    total: 50,
  });
  assert.equal(shippingOnly.confirmLine, 'คืนเงินเต็มจำนวน ฿50.00 โดยร้านโอนคืน');

  for (const none of [null, undefined]) {
    const copy = display.refundCopy(none);
    assert.equal(copy.total, null, 'no figure without a preview');
    assert.equal(copy.split, null);
    assert.equal(copy.ifApproved, 'ระบบคืนเต็มจำนวนที่รับจริงตามช่องทางที่ลูกค้าชำระ ยอดและผลแสดงในการ์ดหลังอนุมัติ');
    assert.equal(copy.confirmLine, 'คืนเงินเต็มจำนวนที่รับจริงตามช่องทางที่ลูกค้าชำระ');
  }
});

// --- R5 / R6: the pending request and its confirm dialog -------------------------

/** useState and useRef that keep their values between calls; the last render's effects run on `effects()`. */
function harness() {
  const slots = [];
  let at = 0;
  let pending = [];
  return {
    begin() {
      at = 0;
      pending = [];
    },
    effects() {
      for (const run of pending) run();
    },
    react: {
      useEffect: (run) => pending.push(run),
      useId: () => 'note',
      // A ref lives as long as the component, as in React.
      useRef(value) {
        const slot = at++;
        if (!(slot in slots)) slots[slot] = { current: value };
        return slots[slot];
      },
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
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function pendingCard({ canEdit = true, fail = false, method = 'delivery', preview = null } = {}) {
  const calls = [];
  const decided = [];
  const focused = [];
  const state = harness();
  let release;
  // The confirm dialog's own button is found by its class; this stands in for it.
  const document = {
    querySelector: (selector) =>
      selector === '.ka-sf-d-confirm .ka-btn--danger' ? { focus: () => focused.push('confirm') } : null,
  };
  const load = sourceLoader({
    react: state.react,
    'react/jsx-runtime': jsxRuntime,
    '@/models/store-fulfillment': class {
      decideCancellation(id, body) {
        calls.push({ id, ...body });
        return new Promise((resolve, reject) => {
          release = () => (fail ? reject(new Error('ผู้ให้บริการไม่ตอบ')) : resolve({}));
        });
      }
    },
    '@/lib/api-error': { getApiErrorMessage: (err) => err.message },
    '@/components/StatusBadge': 'badge',
    '@/components/ConfirmDialog': 'confirm-dialog',
    './sf-fold': 'sf-fold',
    './sf-icon': 'icon',
  }, { document });
  const Card = load('src/app/admin/store-fulfillment/components/cancellation-card.tsx').default;
  const props = {
    cancellation: {
      requestId: 'req-1',
      status: 'pending',
      reason: 'สั่งผิดสี',
      createdAt: '2026-12-01T03:00:00.000Z',
      refund: null,
      refundPreview: preview,
    },
    canEdit,
    onChanged: () => decided.push('changed'),
    onDecided: () => decided.push('decided'),
    saleOrderCode: 'SO202612010001',
    fulfillmentMethod: method,
  };
  const render = () => {
    state.begin();
    // The card picks the pending box; render that box with the same state slots.
    const outer = Card(props);
    state.begin();
    return outer.type(outer.props);
  };
  /** Renders, lets the reject button stand for a real one, then runs that render's effects. */
  const settled = () => {
    const tree = render();
    const reject = buttonNamed(tree, 'ไม่อนุมัติและปลดการพักส่ง');
    if (reject?.props.ref) reject.props.ref.current = { focus: () => focused.push('reject') };
    state.effects();
    return tree;
  };
  return { render, settled, calls, decided, focused, release: () => release() };
}

const find = (tree, predicate) => elements(tree).find(predicate);
const buttonNamed = (tree, name) => find(tree, (node) => node.type === 'button' && text(node) === name);
const dialogOf = (tree) => find(tree, (node) => node.type === 'confirm-dialog');

test('R5/A5: the note has a real label, the hold and the refund are worded, the old banner is gone', () => {
  const card = pendingCard({ preview: { order: { amount: 890, channel: 'gateway' }, shipping: [], total: 890 } });
  const tree = card.render();
  const label = find(tree, (node) => node.type === 'label');
  const box = find(tree, (node) => node.type === 'textarea');
  assert.equal(text(label), 'หมายเหตุถึงลูกค้า (ไม่บังคับ)');
  assert.equal(label.props.htmlFor, box.props.id);
  assert.equal(box.props.maxLength, 500);
  assert.equal(box.props.placeholder, undefined, 'the label, not a placeholder, names it');
  const words = text(tree);
  assert.match(words, /รอคุณพิจารณา: ลูกค้าขอยกเลิกคำสั่งซื้อ/);
  assert.match(words, /ระหว่างรอ การบันทึกพัสดุถูกพักไว้/);
  assert.match(words, /ยกเลิกทั้งคำสั่งซื้อ และคืนเงินเต็มจำนวนผ่านผู้ให้บริการชำระเงิน/);
  assert.match(words, /ยอดคืน฿890\.00/);
  assert.match(words, /ถ้าไม่อนุมัติ การพักส่งจะถูกปลด และบันทึกพัสดุต่อได้/);
  assert.doesNotMatch(words, /ระหว่างรอพิจารณา ระบบพัก/);
  assert.ok(buttonNamed(tree, 'อนุมัติยกเลิกและคืนเงินเต็มจำนวน'));
  assert.ok(buttonNamed(tree, 'ไม่อนุมัติและปลดการพักส่ง'));
});

test('D6 ง: without edit the box keeps its heading and the first two cells, and no form', () => {
  const tree = pendingCard({ canEdit: false, method: 'pickup' }).render();
  const words = text(tree);
  assert.match(words, /รอคุณพิจารณา/);
  assert.match(words, /คำขอจากลูกค้า/);
  assert.match(words, /ถ้าอนุมัติ/);
  assert.match(words, /ระหว่างรอ การส่งมอบถูกพักไว้/);
  assert.match(words, /และส่งมอบต่อได้/);
  assert.match(words, /ระบบคืนเต็มจำนวนที่รับจริง/, 'no preview: no figure');
  assert.doesNotMatch(words, /ยอดคืน/);
  assert.equal(find(tree, (node) => node.type === 'form'), undefined);
  assert.equal(find(tree, (node) => node.type === 'textarea'), undefined);
  assert.equal(elements(tree).filter((node) => node.type === 'button').length, 0);
});

test('R6/A6: approving opens the dialog first; going back calls nothing and keeps the note', () => {
  const card = pendingCard();
  let tree = card.render();
  find(tree, (node) => node.type === 'textarea').props.onChange({ target: { value: 'ขอบคุณค่ะ' } });
  tree = card.render();
  assert.equal(dialogOf(tree).props.isOpen, false);
  buttonNamed(tree, 'อนุมัติยกเลิกและคืนเงินเต็มจำนวน').props.onClick();
  tree = card.render();
  const dialog = dialogOf(tree);
  assert.equal(dialog.props.isOpen, true);
  assert.equal(card.calls.length, 0, 'no request before the confirmation');
  assert.equal(dialog.props.title, 'ยืนยันอนุมัติยกเลิก SO202612010001');
  assert.equal(dialog.props.message, 'คำสั่งซื้อถูกยกเลิกทั้งใบทันที ย้อนกลับไม่ได้');
  assert.equal(dialog.props.confirmLabel, 'อนุมัติยกเลิกและคืนเงิน');
  assert.equal(dialog.props.cancelLabel, 'กลับไปตรวจ');
  assert.equal(dialog.props.tone, 'danger');
  assert.equal(dialog.props.closeOnConfirm, false);
  const lines = elements(dialog.props.children).filter((node) => node.type === 'li').map(text);
  assert.deepEqual(lines, [
    'คืนเงินเต็มจำนวนที่รับจริงตามช่องทางที่ลูกค้าชำระ ผลการคืนเงินแสดงในการ์ดคำขอยกเลิก',
    'หมายเหตุที่กรอกไว้จะส่งถึงลูกค้า',
  ]);
  dialog.props.onCancel();
  tree = card.render();
  assert.equal(dialogOf(tree).props.isOpen, false);
  assert.equal(card.calls.length, 0);
  assert.equal(find(tree, (node) => node.type === 'textarea').props.value, 'ขอบคุณค่ะ');
});

test('R6/A6: the note line is only there when a note was typed', () => {
  const card = pendingCard({ preview: { order: { amount: 100, channel: 'gateway' }, shipping: [], total: 100 } });
  let tree = card.render();
  find(tree, (node) => node.type === 'textarea').props.onChange({ target: { value: '   ' } });
  buttonNamed(card.render(), 'อนุมัติยกเลิกและคืนเงินเต็มจำนวน').props.onClick();
  tree = card.render();
  const lines = elements(dialogOf(tree).props.children).filter((node) => node.type === 'li').map(text);
  assert.deepEqual(lines, ['คืนเงินเต็มจำนวน ฿100.00 ผ่านผู้ให้บริการชำระเงิน ผลการคืนเงินแสดงในการ์ดคำขอยกเลิก']);
});

test('R6/A6: confirming sends approve once, even when pressed twice, with the note; success closes it', async () => {
  const card = pendingCard();
  find(card.render(), (node) => node.type === 'textarea').props.onChange({ target: { value: 'คืนเงินให้แล้ว' } });
  buttonNamed(card.render(), 'อนุมัติยกเลิกและคืนเงินเต็มจำนวน').props.onClick();
  const dialog = dialogOf(card.render());
  dialog.props.onConfirm();
  dialog.props.onConfirm();
  assert.equal(card.calls.length, 1, 'a second press while the first runs sends nothing');
  assert.deepEqual(card.calls[0], { id: 'req-1', decision: 'approve', note: 'คืนเงินให้แล้ว' });
  const busy = dialogOf(card.render());
  assert.equal(busy.props.busy, true, 'busy: buttons wait and the dialog cannot close');
  card.release();
  await settle();
  assert.equal(dialogOf(card.render()).props.isOpen, false);
  assert.deepEqual(card.decided, ['decided']);
});

test('R6/A6: a failed approval keeps the dialog open with the reason, and it can be tried again', async () => {
  const card = pendingCard({ fail: true });
  buttonNamed(card.render(), 'อนุมัติยกเลิกและคืนเงินเต็มจำนวน').props.onClick();
  dialogOf(card.render()).props.onConfirm();
  card.release();
  await settle();
  const failed = dialogOf(card.render());
  assert.equal(failed.props.isOpen, true);
  assert.equal(failed.props.error, 'ผู้ให้บริการไม่ตอบ');
  assert.equal(failed.props.busy, false);
  assert.deepEqual(card.decided, []);
  failed.props.onConfirm();
  assert.equal(card.calls.length, 2, 'pressed again after the failure');
});

test('R5/A5: rejecting goes straight through once; a failure stays in the box with the note', async () => {
  const card = pendingCard({ fail: true });
  find(card.render(), (node) => node.type === 'textarea').props.onChange({ target: { value: 'ส่งแล้ว' } });
  const reject = buttonNamed(card.render(), 'ไม่อนุมัติและปลดการพักส่ง');
  reject.props.onClick();
  reject.props.onClick();
  assert.equal(card.calls.length, 1);
  assert.deepEqual(card.calls[0], { id: 'req-1', decision: 'reject', note: 'ส่งแล้ว' });
  assert.equal(dialogOf(card.render()).props.isOpen, false, 'no dialog for rejecting');
  card.release();
  await settle();
  const tree = card.render();
  const alert = find(tree, (node) => node.props?.role === 'alert');
  assert.equal(text(alert), 'ผู้ให้บริการไม่ตอบ');
  assert.equal(find(tree, (node) => node.type === 'textarea').props.value, 'ส่งแล้ว');
  assert.equal(buttonNamed(tree, 'ไม่อนุมัติและปลดการพักส่ง').props.disabled, false, 'can be pressed again');
});

test('R11/A11: a failed decision puts focus back on the button that sent it, once it is enabled', async () => {
  const approve = pendingCard({ fail: true });
  buttonNamed(approve.render(), 'อนุมัติยกเลิกและคืนเงินเต็มจำนวน').props.onClick();
  dialogOf(approve.render()).props.onConfirm();
  approve.settled();
  assert.deepEqual(approve.focused, [], 'nothing moves while the request runs');
  approve.release();
  await settle();
  approve.settled();
  assert.deepEqual(approve.focused, ['confirm'], 'the dialog stays open with focus on its confirm button');
  approve.settled();
  assert.deepEqual(approve.focused, ['confirm'], 'once');

  const reject = pendingCard({ fail: true });
  buttonNamed(reject.render(), 'ไม่อนุมัติและปลดการพักส่ง').props.onClick();
  reject.release();
  await settle();
  reject.settled();
  assert.deepEqual(reject.focused, ['reject']);
});

test('review F4: after a decision went through, neither button can send another', async () => {
  for (const decision of ['approve', 'reject']) {
    const card = pendingCard();
    if (decision === 'approve') {
      buttonNamed(card.render(), 'อนุมัติยกเลิกและคืนเงินเต็มจำนวน').props.onClick();
      dialogOf(card.render()).props.onConfirm();
    } else {
      buttonNamed(card.render(), 'ไม่อนุมัติและปลดการพักส่ง').props.onClick();
    }
    card.release();
    await settle();
    const tree = card.settled();
    assert.deepEqual(card.decided, ['decided'], decision);
    assert.deepEqual(card.focused, [], `${decision}: success leaves focus to the page (R11)`);
    for (const name of ['อนุมัติยกเลิกและคืนเงินเต็มจำนวน', 'ไม่อนุมัติและปลดการพักส่ง']) {
      assert.equal(buttonNamed(tree, name).props.disabled, true, `${decision}: ${name}`);
    }
    buttonNamed(tree, 'ไม่อนุมัติและปลดการพักส่ง').props.onClick();
    dialogOf(tree).props.onConfirm();
    assert.equal(card.calls.length, 1, `${decision}: nothing more is sent before the card is replaced`);
  }
});

// --- R9 / R10: the fold and what a shut card says ----------------------------------

/** One SfFold whose width can change between renders, with its state kept as React would. */
function foldAt(props = {}) {
  const state = harness();
  let phone = true;
  const load = sourceLoader({
    react: state.react,
    'react/jsx-runtime': jsxRuntime,
    '@/hooks/useMediaQuery': { useIsPhone: () => phone },
  });
  const SfFold = load('src/app/admin/store-fulfillment/components/sf-fold.tsx').default;
  return (wide) => {
    phone = !wide;
    state.begin();
    return SfFold({ title: 'พัสดุ', meta: '1 พัสดุ', children: 'body', ...props });
  };
}
const toggled = (tree, open) => tree.props.onToggle({ currentTarget: { open } });
const headingIn = (node) => find(node, (child) => child.type === 'h2');

test('review F1/F10: one <details> at every width; the body keeps its place, only the head row moves', () => {
  const render = foldAt();
  const phoneTree = render(false);
  const wideTree = render(true);
  assert.equal(phoneTree.type, 'details');
  assert.equal(wideTree.type, 'details', 'no <section> swap at 640px: React would remount the body');
  const [phoneSummary, phoneHead, phoneBody] = phoneTree.props.children;
  const [wideSummary, wideHead, wideBody] = wideTree.props.children;
  assert.equal(phoneBody.props.className, 'ka-sf-d-fold__body');
  assert.equal(wideBody.props.className, phoneBody.props.className, 'the body sits in the same place at both widths');
  assert.equal(phoneHead, false);
  // A phone: the summary is the fold line with the heading and what the card holds.
  assert.equal(phoneSummary.type, 'summary');
  assert.equal(text(headingIn(phoneSummary)), 'พัสดุ');
  assert.match(text(phoneSummary), /1 พัสดุ/);
  assert.match(phoneTree.props.className, /ka-sf-d-fold--phone/);
  // From 640px: the summary keeps only the chevron (hidden by CSS); the heading is in a plain head row.
  assert.equal(headingIn(wideSummary), undefined, 'no control that cannot fold is read out (F10)');
  assert.equal(wideHead.type, 'div');
  assert.match(wideHead.props.className, /ka-sf-d-head/);
  assert.equal(text(headingIn(wideHead)), 'พัสดุ');
  assert.equal(headingIn(wideHead).props.tabIndex, -1, 'focusable from code for R11');
  assert.match(wideTree.props.className, /ka-sf-d-fold--static/);
  assert.match(foldAt({ flush: true })(true).props.children[1].props.className, /ka-sf-d-head--flush/);
});

test('review F9: a fold shut on a phone is open from 640px up, and the phone choice comes back', () => {
  const render = foldAt({ openOnPhone: true });
  assert.equal(render(false).props.open, true, 'the parcels start open on a phone');
  toggled(render(false), false);
  assert.equal(render(false).props.open, false, 'shut by a tap');
  assert.equal(render(true).props.open, true, 'wide: open, whatever the phone said');
  toggled(render(true), false);
  assert.equal(render(true).props.open, true, 'a toggle while wide does not change the phone choice');
  assert.equal(render(false).props.open, false, 'back on a phone: still shut as the user left it');

  const other = foldAt();
  assert.equal(other(false).props.open, false, 'other cards start shut on a phone');
  toggled(other(false), true);
  assert.equal(other(true).props.open, true);
  assert.equal(other(false).props.open, true, 'opened on a phone stays open after a trip to 640px and back');
});

test('review F14: a card worked in from 640px up stays open on a phone; one never touched folds shut', () => {
  const worked = foldAt();
  worked(true).props.onFocus();
  assert.equal(worked(false).props.open, true, 'typing in it when the phone turns upright: the field stays shown');
  const untouched = foldAt();
  untouched(true);
  assert.equal(untouched(false).props.open, false, 'not worked in: shut, as the phone design starts it');
  const phoneShut = foldAt({ openOnPhone: true });
  toggled(phoneShut(false), false);
  phoneShut(false).props.onFocus();
  assert.equal(phoneShut(false).props.open, false, 'focus on a phone does not open what the user shut');
});

test('review F6: the conversion card names its state beside the title', () => {
  const charge = (status, amount, issuedAt) => ({ status, amount, issuedAt });
  const none = { conversion: null, shippingCharges: [] };
  assert.equal(display.conversionMeta(none, true), 'ลูกค้าพลาดนัด เปลี่ยนเป็นจัดส่งได้');
  assert.equal(display.conversionMeta(none, false), undefined);
  assert.equal(display.conversionMeta({ conversion: { convertedAt: 'x' }, shippingCharges: [] }, false), 'ส่งฟรี');
  const charges = [
    charge('paid', '60.00', '2026-12-01T03:00:00.000Z'),
    charge('awaiting_payment', '45.00', '2026-12-03T03:00:00.000Z'),
    charge('void', '30.00', '2026-12-02T03:00:00.000Z'),
  ];
  assert.equal(display.conversionMeta({ conversion: null, shippingCharges: charges }, false), 'รอลูกค้าชำระ 45.00 บาท', 'the latest charge');
  assert.equal(
    display.conversionMeta({ conversion: { convertedAt: 'x' }, shippingCharges: [charges[0]] }, true),
    'ชำระแล้ว 60.00 บาท',
  );
  assert.equal(
    display.conversionMeta({ conversion: null, shippingCharges: [charge('pending_review', '50.00', 'z')] }, false),
    'รอพิจารณา 50.00 บาท',
  );
});

// --- The order view: order of cards, the delivery box, focus after a save ---------

function orderView(set = {}, { permissions = ['add', 'edit'], phone = false, embedded = false, createOpen = false } = {}) {
  const focused = [];
  const effects = [];
  const load = sourceLoader({
    react: {
      useId: () => 'reason',
      // The only boolean state is whether the new-parcel dialog is open.
      useState: (value) => [value === false && createOpen ? true : value, () => {}],
      useRef: (value) => ({ current: value }),
      useEffect: (run) => effects.push(run),
    },
    'react/jsx-runtime': jsxRuntime,
    'next/link': 'a',
    '@/components/StatusBadge': 'badge',
    '@/hooks/usePermissions': {
      usePermissions: () => ({ can: (menu, action) => menu === 'store_fulfillment' && permissions.includes(action) }),
    },
    '@/hooks/useMediaQuery': { useIsPhone: () => phone },
    '../../sale-orders/lib/so-display': { revealAndFocus: (target) => focused.push(target) },
    './create-parcel-modal': 'create-parcel',
    './parcel-card': 'parcel-card',
    './pickup-card': {
      __esModule: true,
      default: 'pickup-work',
      PickupFollowUpCards: 'pickup-follow-up',
      PickupWindow: 'pickup-window',
      usePickupAction: (onChanged) => ({ onChanged }),
    },
    './cancellation-card': 'cancellation-card',
    './delivery-conversion-card': 'delivery-conversion-card',
    './tax-invoice-card': 'tax-invoice-card',
    './return-card': 'return-card',
    './sf-fold': 'sf-fold',
    './sf-icon': 'icon',
    '../store-fulfillment.css': {},
  });
  const Component = load('src/app/admin/store-fulfillment/components/store-order-fulfillment.tsx').default;
  const changed = [];
  const order = {
    storeOrderId: 'order-1',
    saleOrderCode: 'SO202612010001',
    status: 'paid',
    fulfillmentMethod: 'delivery',
    customerName: 'สมหญิง ใจดี',
    customerPhone: '0811111111',
    customerType: 'member',
    createdAt: '2026-12-01T03:00:00.000Z',
    total: 1250,
    custom: null,
    cancellation: null,
    pickup: null,
    taxInvoice: null,
    returns: null,
    shippingCharges: [],
    defaultAddress: null,
    items: [line(5, 2)],
    parcels: [parcel('shipped', 2)],
    ...set,
  };
  const tree = expand(Component({ order, onChanged: () => changed.push('changed'), embedded }));
  const all = elements(tree);
  return { tree, all, words: text(tree), focused, effects, changed, order };
}

/** The top-level cards of the view, by what they are. */
function cardOrder(view) {
  const root = view.all.find((node) => node.props?.className?.includes?.('ka-sf-d') && node.props.className.includes('ka-sf-order'));
  const kids = [root.props.children].flat(Infinity).filter((node) => node && typeof node === 'object');
  return kids.map((node) => {
    const cls = node.props?.className ?? '';
    if (cls.includes('ka-sf-d-doc')) return 'header';
    if (cls.includes('ka-sf-ban')) return 'custom-banner';
    if (cls.includes('ka-sf-d-now')) return 'delivery-work';
    if (cls.includes('ka-sf-d-row')) return 'bottom-row';
    if (node.type === 'section') return 'items';
    if (node.type === 'sf-fold') return 'parcels';
    return node.type;
  });
}

test('R1: header, the one work box, items, parcels, returns, bottom row; no side column or old banner', () => {
  const view = orderView({ returns: { returnableLines: [], history: [] }, taxInvoice: { requestedStage: 'checkout' } });
  assert.deepEqual(cardOrder(view), ['header', 'delivery-work', 'items', 'parcels', 'return-card', 'bottom-row']);
  assert.doesNotMatch(JSON.stringify(view.tree), /ka-sf-(grid|stack|aside|hero|steps)\b/);
  const pending = orderView({ cancellation: { status: 'pending', requestId: 'r' } });
  assert.deepEqual(cardOrder(pending), ['header', 'cancellation-card', 'items', 'parcels', 'bottom-row']);
  assert.doesNotMatch(pending.words, /ระหว่างรอพิจารณา ระบบพัก/);
  const bottom = pending.all.find((node) => node.props?.className === 'ka-sf-d-row');
  assert.equal(elements(bottom).some((node) => node.type === 'cancellation-card'), false);
  const rejected = orderView({ cancellation: { status: 'rejected', requestId: 'r' } });
  assert.deepEqual(cardOrder(rejected), ['header', 'delivery-work', 'items', 'parcels', 'bottom-row']);
  const inRow = elements(rejected.all.find((node) => node.props?.className === 'ka-sf-d-row')).find((node) => node.type === 'cancellation-card');
  assert.equal(inRow.props.fold, true);
});

test('R2: the header carries the address row, the facts and the badges', () => {
  const view = orderView({
    defaultAddress: {
      recipientName: 'สมชาย',
      recipientPhone: '0899999999',
      addressLine1: '99/1 ถนนยาว',
      addressLine2: null,
      district: 'บางรัก',
      province: 'กรุงเทพมหานคร',
      postalCode: '10500',
    },
  });
  const facts = view.all.filter((node) => node.type === 'dt').map(text);
  assert.deepEqual(facts, ['ลูกค้า', 'เบอร์โทร', 'ประเภทลูกค้า', 'ยอดรวม', 'ที่อยู่จัดส่ง']);
  assert.match(view.words, /สมชาย · 0899999999 · 99\/1 ถนนยาว บางรัก กรุงเทพมหานคร 10500/);
  assert.match(view.words, /฿1,250\.00/);
  assert.equal(view.all.find((node) => node.type === 'h1')?.props.children, 'SO202612010001');
  const noAddress = orderView();
  const addressRow = noAddress.all.find((node) => node.type === 'div' && node.props?.className === 'ka-sf-d-wide');
  assert.equal(text(addressRow), 'ที่อยู่จัดส่ง-');
});

test('D6 ฉ: on a phone page the heading is the customer; embedded keeps the code as h2', () => {
  const page = orderView({}, { phone: true });
  assert.equal(text(page.all.find((node) => node.type === 'h1')), 'สมหญิง ใจดี');
  assert.deepEqual(page.all.filter((node) => node.type === 'dt').map(text).slice(0, 4), ['เบอร์โทร', 'ยอดรวม', 'ประเภทลูกค้า', 'สั่งเมื่อ']);
  const modal = orderView({}, { phone: true, embedded: true });
  assert.equal(modal.all.find((node) => node.type === 'h1'), undefined);
  assert.equal(text(modal.all.find((node) => node.type === 'h2' && node.props.className?.includes('ka-sf-d-title'))), 'SO202612010001');
  // A guest who left no name: the heading names the order, never "-", and never the recipient (review F12).
  const h1Of = (set) => text(orderView(set, { phone: true }).all.find((node) => node.type === 'h1'));
  assert.equal(h1Of({ customerName: null, defaultAddress: { recipientName: 'ผู้รับแทน', addressLine1: 'x' } }), 'SO202612010001');
  assert.equal(h1Of({ customerName: null, defaultAddress: null }), 'SO202612010001');
  assert.equal(h1Of({ customerName: '', defaultAddress: { recipientName: null } }), 'SO202612010001');
});

test('R3/A3: the delivery box shows the count, the bar and step 2 as current, and the button', () => {
  const view = orderView();
  const bar = view.all.find((node) => node.props?.role === 'progressbar');
  assert.equal(bar.props['aria-valuenow'], 40);
  assert.equal(bar.props['aria-valuemin'], 0);
  assert.equal(bar.props['aria-valuemax'], 100);
  assert.equal(bar.props['aria-valuetext'], 'ลงพัสดุแล้ว 2 จาก 5 ชิ้น');
  assert.match(view.words, /รอลงพัสดุ/);
  assert.match(view.words, /ลงแล้ว 2 จาก 5 ชิ้น/);
  assert.match(view.words, /1 พัสดุ · คงเหลือ 3 ชิ้น/);
  const current = view.all.find((node) => node.type === 'li' && node.props['aria-current'] === 'step');
  assert.match(text(current), /บันทึกพัสดุ2\/5 ชิ้น/);
  const button = view.all.find((node) => node.type === 'button' && text(node) === 'บันทึกพัสดุใหม่');
  assert.equal(button.props.disabled, false);
});

test('A3: no add permission leaves out the button part; all recorded names why; unpaid shipping too', () => {
  const noAdd = orderView({}, { permissions: ['edit'] });
  assert.equal(noAdd.all.some((node) => node.props?.className === 'ka-sf-d-now__go'), false);
  assert.match(noAdd.words, /รอลงพัสดุ/);

  const recorded = orderView({ items: [line(2, 2)], parcels: [parcel('preparing', 2)] });
  assert.match(recorded.words, /ลงพัสดุครบแล้ว รอยืนยันจัดส่ง/);
  const button = recorded.all.find((node) => node.type === 'button' && text(node) === 'บันทึกพัสดุใหม่');
  assert.equal(button.props.disabled, true);
  const reason = recorded.all.find((node) => node.props?.id === button.props['aria-describedby']);
  assert.equal(text(reason), 'ลงพัสดุครบทั้ง 2 ชิ้นแล้ว ไม่มีสินค้าคงเหลือให้บันทึก');

  const owed = orderView({ shippingCharges: [{ status: 'awaiting_payment', amount: 50 }] });
  const owedButton = owed.all.find((node) => node.type === 'button' && text(node) === 'บันทึกพัสดุใหม่');
  assert.equal(owedButton.props.disabled, true);
  assert.match(owed.words, /รอลูกค้าชำระค่าจัดส่ง 50 บาท จึงจะบันทึกพัสดุได้/);
});

test('D6 ข: an order not paid yet has no work box; its steps stay in the header', () => {
  const view = orderView({ status: 'awaiting_payment', parcels: [] });
  assert.deepEqual(cardOrder(view), ['header', 'items', 'parcels', 'bottom-row']);
  const header = view.all.find((node) => node.props?.className?.includes?.('ka-sf-d-doc'));
  assert.ok(elements(header).some((node) => node.type === 'ol'), 'the steps are in the header card');
});

test('D6 ค: a pickup order gets its box only to announce or hand over; the unpaid sentence is in the header', () => {
  const ready = orderView({ fulfillmentMethod: 'pickup', pickup: pickupOf('ready'), parcels: [] });
  assert.deepEqual(cardOrder(ready), ['header', 'pickup-work', 'items', 'bottom-row']);
  assert.equal(ready.all.find((node) => node.type === 'pickup-work').props.kind, 'pickup-handover');
  assert.deepEqual(ready.all.filter((node) => node.type === 'th' && node.props.scope === 'col').map(text), ['สินค้า', 'จำนวน']);
  const noEdit = orderView({ fulfillmentMethod: 'pickup', pickup: pickupOf('ready'), parcels: [] }, { permissions: ['add'] });
  assert.deepEqual(cardOrder(noEdit), ['header', 'items', 'bottom-row']);
  const unpaid = orderView({ fulfillmentMethod: 'pickup', status: 'awaiting_payment', pickup: pickupOf('awaiting_ready'), parcels: [] });
  assert.deepEqual(cardOrder(unpaid), ['header', 'items', 'bottom-row']);
  assert.match(unpaid.words, /คำสั่งซื้อยังไม่ชำระเงิน จึงยังแจ้งพร้อมรับหรือส่งมอบไม่ได้/);
  const facts = ready.all.filter((node) => node.type === 'dt').map(text);
  assert.deepEqual(facts, ['ลูกค้า', 'เบอร์โทร', 'ประเภทลูกค้า', 'แจ้งพร้อมรับเมื่อ', 'ครบกำหนดรับ', 'เก็บสินค้าถึง', 'ยอดรวม']);
  const collected = orderView({
    fulfillmentMethod: 'pickup',
    pickup: { ...pickupOf('picked_up'), pickedUpAt: '2026-12-02T03:00:00.000Z', recipientName: 'สมศรี' },
    parcels: [],
  });
  assert.match(collected.words, /ส่งมอบแล้ว.* · ผู้มารับ: สมศรี/);
});

test('D7: the parcel cards are told about a pending request', () => {
  const view = orderView({ cancellation: { status: 'pending', requestId: 'r' } });
  assert.equal(view.all.find((node) => node.type === 'parcel-card').props.cancellationStatus, 'pending');
});

test('R11/A11: after a save the matching heading is focused once the order is read again', () => {
  const cases = [
    {
      name: 'approve or reject',
      view: () => orderView({ cancellation: { status: 'pending', requestId: 'r' } }),
      heading: (view) => view.all.find((node) => node.type === 'cancellation-card').props.headingRef,
      save: (view) => view.all.find((node) => node.type === 'cancellation-card').props.onDecided(),
    },
    {
      name: 'new parcel',
      view: () => orderView({}, { createOpen: true }),
      heading: (view) => view.all.find((node) => node.type === 'sf-fold').props.headingRef,
      save: (view) => view.all.find((node) => node.type === 'create-parcel').props.onSuccess(),
    },
    {
      name: 'hand over',
      view: () => orderView({ fulfillmentMethod: 'pickup', pickup: pickupOf('ready'), parcels: [] }),
      heading: (view) => view.all.find((node) => node.props?.className?.includes?.('ka-sf-d-title')).props.ref,
      save: (view) => view.all.find((node) => node.type === 'pickup-work').props.action.onChanged('handover'),
    },
    {
      name: 'announce ready',
      view: () => orderView({ fulfillmentMethod: 'pickup', pickup: pickupOf('awaiting_ready'), parcels: [] }),
      heading: (view) => view.all.find((node) => node.props?.className?.includes?.('ka-sf-d-title')).props.ref,
      save: (view) => view.all.find((node) => node.type === 'pickup-work').props.action.onChanged('ready'),
    },
  ];
  for (const { name, view: make, heading, save } of cases) {
    const view = make();
    const marker = { name };
    heading(view).current = marker;
    view.effects.at(-1)();
    assert.deepEqual(view.focused, [], `${name}: nothing is focused on an ordinary render`);
    save(view);
    assert.deepEqual(view.changed, ['changed'], `${name}: the order is read again`);
    // The effect runs when the order read again arrives.
    view.effects.at(-1)();
    assert.deepEqual(view.focused, [marker], name);
    view.effects.at(-1)();
    assert.equal(view.focused.length, 1, `${name}: focus moves once, not on every later render`);
  }
  // Saving a contact or an appointment keeps focus where it is.
  const pickup = orderView({ fulfillmentMethod: 'pickup', pickup: pickupOf('ready'), parcels: [] });
  pickup.all.find((node) => node.type === 'pickup-work').props.action.onChanged('contact');
  pickup.effects.at(-1)();
  assert.deepEqual(pickup.focused, []);
  assert.deepEqual(pickup.changed, ['changed']);
});
