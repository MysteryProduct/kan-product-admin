import { test } from 'node:test';
import assert from 'node:assert/strict';
import sourceLoader from './load-source.mjs';

// TASK-0217: cancelling a Custom request on the sale order page, and taking a
// Custom order back on the parcel page. The real components are called as
// functions, the way custom-fulfillment-ui.test.mjs does it; nothing is drawn,
// so layout and focus movement are not what these tests show.

const jsx = (type, props) => ({ type, props });
const jsxRuntime = { jsx, jsxs: jsx, Fragment: 'fragment' };
const plain = (value) => JSON.parse(JSON.stringify(value));
const settle = () => new Promise((resolve) => setImmediate(resolve));

function elements(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const child of node) elements(child, out);
    return out;
  }
  out.push(node);
  elements(node.props?.children, out);
  return out;
}
function text(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node !== 'object') return String(node);
  if (Array.isArray(node)) return node.map(text).join('');
  return text(node.props?.children);
}
const ofType = (tree, type) => elements(tree).filter((node) => node.type === type);
const button = (tree, label) =>
  ofType(tree, 'button').find((node) => text(node) === label);

/** Hooks that keep their values between calls; `seed` presets useState slots. */
function stateful(seed = {}) {
  const slots = [];
  const refs = [];
  let at = 0;
  let refAt = 0;
  return {
    begin() {
      at = 0;
      refAt = 0;
    },
    peek: (slot) => slots[slot],
    useEffect: () => {},
    useId: () => 'f',
    useRef(value) {
      const slot = refAt++;
      if (!(slot in refs)) refs[slot] = { current: value };
      return refs[slot];
    },
    useState(initial) {
      const slot = at++;
      if (!(slot in slots))
        slots[slot] =
          slot in seed ? seed[slot] : typeof initial === 'function' ? initial() : initial;
      return [
        slots[slot],
        (next) => {
          slots[slot] = typeof next === 'function' ? next(slots[slot]) : next;
        },
      ];
    },
  };
}
/** A react double whose hooks belong to whichever component is being drawn. */
function reactFor(holder) {
  return {
    useEffect: (...args) => holder.current.useEffect(...args),
    useId: () => holder.current.useId(),
    useRef: (value) => holder.current.useRef(value),
    useState: (initial) => holder.current.useState(initial),
  };
}

// --- The sale order page: "การยกเลิกคำขอ" ------------------------------------

const cancellationRow = (set = {}) => ({
  id: 'cc-1',
  customRequestId: 'cr-1',
  status: 'pending',
  requestedBy: 'employee',
  reason: 'ลูกค้าเปลี่ยนใจ',
  createdAt: '2026-11-26T03:00:00.000Z',
  refundAccount: { name: 'สมหญิง ใจดี', bank: 'กสิกรไทย', number: '123-4-56789-0' },
  decidedAt: null,
  decisionNote: null,
  productionStage: null,
  jobOrderId: null,
  jobOrderCode: null,
  paidAmount: null,
  refundAmount: null,
  refundDue: false,
  refund: null,
  ...set,
});
const OPEN_PREVIEW = {
  canRequest: true,
  blocked: null,
  productionStage: 'in_progress',
  paidAmount: 240,
  refundAmount: 120,
};
const viewOf = (set = {}) => ({
  customRequestId: 'cr-1',
  canRequest: false,
  preview: OPEN_PREVIEW,
  current: null,
  history: [],
  ...set,
});
const EVERY = ['sale_orders:view', 'sale_orders:reject', 'payment_receipts:add', 'payment_receipts:view'];

// useState slots of the component, in the order it declares them.
const SLOT = { data: 0, reload: 2, formOpen: 3, reason: 4, account: 5, note: 6, transfer: 7, confirming: 11 };

function cancellation(view, { permissions = EVERY, seed = {}, fail, props = {}, answer } = {}) {
  const posts = [];
  const gets = [];
  const events = [];
  const hooks = stateful({
    [SLOT.data]: { code: 'CU256911260003', jobOrderId: 'job-1', view },
    ...seed,
  });
  const load = sourceLoader(
    {
      react: reactFor({ current: hooks }),
      'react/jsx-runtime': jsxRuntime,
      'next/link': 'a',
      '@/lib/axios': {
        get: async (url) => {
          gets.push(url);
          return { data: answer?.(url) ?? {} };
        },
        post: async (url, body) => {
          posts.push({ url, body: plain(body) });
          if (fail) throw new Error(fail);
          return { data: {} };
        },
      },
      '@/hooks/usePendingWork': { refreshPendingWork: () => events.push('pending-work') },
      '@/hooks/usePermissions': {
        usePermissions: () => ({
          can: (menu, action = 'view') => permissions.includes(`${menu}:${action}`),
        }),
      },
      '@/lib/api-error': { getApiErrorMessage: (error) => error.message },
      '@/components/ConfirmDialog': 'confirm',
      '@/components/StatusBadge': 'badge',
      '@/components/Modal': 'modal',
      '@/components/DateField': 'date-field',
      'react-dom': { createPortal: (node, target) => ({ type: 'portal', props: { children: node, target } }) },
    },
    { document: { getElementById: () => null } },
  );
  const Component = load('src/app/admin/sale-orders/components/custom-cancellation.tsx').default;
  const draw = (more = {}) => {
    hooks.begin();
    return Component({ orderId: 'so-1', onSuccess: () => events.push('success'), ...props, ...more });
  };
  return { draw, posts, gets, events, peek: hooks.peek, hooks };
}
const submit = (tree) => ofType(tree, 'form')[0].props.onSubmit({ preventDefault() {} });
const dialog = (tree) => ofType(tree, 'confirm')[0];

const APPROVED = cancellationRow({
  status: 'approved',
  decidedAt: '2026-11-26T04:00:00.000Z',
  productionStage: 'in_progress',
  jobOrderId: 'job/1',
  jobOrderCode: 'JO256911260007',
  paidAmount: 240,
  refundAmount: 120,
  refundDue: true,
});
const CLOSED = { canRequest: false, blocked: 'cancelled' };

// Owner decision D7: reading a cancellation needs the permission that cancels
// a sale order, because the view carries the customer's bank account.
test('without the sale order reject permission the section is not drawn, whatever else is held', () => {
  for (const view of [
    viewOf({ canRequest: true }),
    viewOf({ current: cancellationRow() }),
    viewOf({ current: APPROVED, preview: CLOSED }),
  ]) {
    const ui = cancellation(view, {
      permissions: ['sale_orders:view', 'sale_orders:approve', 'payment_receipts:add', 'payment_receipts:view'],
    });
    assert.equal(ui.draw(), null);
  }
});

test('without that permission nothing is asked of the API either', () => {
  const calls = [];
  const effects = [];
  const load = sourceLoader({
    react: {
      useEffect: (run) => effects.push(run),
      useId: () => 'f',
      useRef: (value) => ({ current: value }),
      useState: (value) => [typeof value === 'function' ? value() : value, () => {}],
    },
    'react/jsx-runtime': jsxRuntime,
    'next/link': 'a',
    '@/lib/axios': {
      get: async (url) => {
        calls.push(url);
        return { data: {} };
      },
    },
    '@/hooks/usePendingWork': { refreshPendingWork: () => {} },
    '@/hooks/usePermissions': {
      usePermissions: () => ({ can: (menu, action = 'view') => `${menu}:${action}` === 'sale_orders:view' }),
    },
    '@/lib/api-error': { getApiErrorMessage: (error) => error.message },
    '@/components/ConfirmDialog': 'confirm',
    '@/components/StatusBadge': 'badge',
  });
  for (const file of ['custom-cancellation.tsx', 'custom-cancellation-queue.tsx']) {
    const Component = load(`src/app/admin/sale-orders/components/${file}`).default;
    assert.equal(Component({ orderId: 'so-1' }), null, file);
  }
  for (const run of effects) run();
  assert.deepEqual(calls, []);
});

test('no request yet: the refund a cancellation would bring, and one button that opens the form', () => {
  const ui = cancellation(viewOf({ canRequest: true }));
  const tree = ui.draw();
  assert.match(text(tree), /ยกเลิกตอนนี้ร้านคืนเงิน 120\.00 บาท/);
  assert.deepEqual(ofType(tree, 'button').map(text), ['บันทึกคำขอยกเลิกแทนลูกค้า']);
  assert.equal(ofType(tree, 'form').length, 0);
});

test('filing a request sends the reason and the account, trimmed, and never an amount', async () => {
  const ui = cancellation(viewOf({ canRequest: true }), {
    seed: {
      [SLOT.formOpen]: true,
      [SLOT.reason]: '  ลูกค้าเปลี่ยนใจ  ',
      [SLOT.account]: { name: ' สมหญิง ใจดี ', bank: 'กสิกรไทย', number: '123-4-56789-0' },
    },
  });
  submit(ui.draw());
  await settle();
  assert.deepEqual(ui.posts, [
    {
      url: '/custom-cancellation/requests/cr-1',
      body: {
        reason: 'ลูกค้าเปลี่ยนใจ',
        refund_account_name: 'สมหญิง ใจดี',
        refund_account_bank: 'กสิกรไทย',
        refund_account_number: '123-4-56789-0',
      },
    },
  ]);
  assert.deepEqual(ui.events, ['pending-work', 'success']);
});

test('a request with money received is not sent until the reason and the whole account are there', () => {
  const ui = cancellation(viewOf({ canRequest: true }), {
    seed: { [SLOT.formOpen]: true, [SLOT.account]: { name: 'สมหญิง', bank: '', number: '' } },
  });
  submit(ui.draw());
  assert.deepEqual(ui.posts, []);
  const tree = ui.draw();
  const flagged = ofType(tree, 'input')
    .concat(ofType(tree, 'textarea'))
    .filter((node) => node.props['aria-invalid']);
  assert.equal(flagged.length, 3, 'reason, bank and number');
  assert.match(text(tree), /กรุณากรอกเหตุผลที่ลูกค้าขอยกเลิก/);
});

test('a request on which nothing was paid asks for no account and sends none', async () => {
  const ui = cancellation(
    viewOf({ canRequest: true, preview: { ...OPEN_PREVIEW, productionStage: 'not_started', paidAmount: 0, refundAmount: 0 } }),
    { seed: { [SLOT.formOpen]: true, [SLOT.reason]: 'เปลี่ยนใจ' } },
  );
  const tree = ui.draw();
  assert.equal(ofType(tree, 'input').length, 0);
  submit(tree);
  await settle();
  assert.deepEqual(ui.posts, [{ url: '/custom-cancellation/requests/cr-1', body: { reason: 'เปลี่ยนใจ' } }]);
});

test('a failed save keeps what was typed and shows the reason as an alert', async () => {
  const ui = cancellation(viewOf({ canRequest: true, preview: { ...OPEN_PREVIEW, paidAmount: 0, refundAmount: 0 } }), {
    seed: { [SLOT.formOpen]: true, [SLOT.reason]: 'เปลี่ยนใจ' },
    fail: 'มีคำขอยกเลิกค้างอยู่แล้ว',
  });
  submit(ui.draw());
  await settle();
  const tree = ui.draw();
  assert.equal(ofType(tree, 'textarea')[0].props.value, 'เปลี่ยนใจ');
  const alerts = elements(tree).filter((node) => node.props?.role === 'alert');
  assert.deepEqual(alerts.map(text), ['มีคำขอยกเลิกค้างอยู่แล้ว']);
  assert.deepEqual(ui.events, []);
});

test('approval goes through the confirmation dialog and sends only the decision and the note', async () => {
  const ui = cancellation(viewOf({ current: cancellationRow() }), { seed: { [SLOT.note]: ' แจ้งลูกค้าแล้ว ' } });
  let tree = ui.draw();
  assert.match(text(tree), /โอนคืน 50% ของ 240\.00 บาท120\.00 บาท/);
  assert.equal(dialog(tree).props.isOpen, false);
  button(tree, 'อนุมัติยกเลิก').props.onClick();
  assert.deepEqual(ui.posts, [], 'the button itself decides nothing');
  tree = ui.draw();
  const confirm = dialog(tree);
  assert.equal(confirm.props.isOpen, true);
  assert.equal(confirm.props.title, 'อนุมัติยกเลิก CU256911260003?');
  assert.match(confirm.props.message, /ย้อนกลับไม่ได้/);
  assert.match(text(confirm), /โอนคืน 120\.00 บาท แล้วมาบันทึกที่นี่/);
  assert.match(text(confirm), /ต้องไปปิดงานที่เมนูผลิตสินค้า/);
  confirm.props.onConfirm();
  await settle();
  assert.deepEqual(ui.posts, [
    {
      url: '/custom-cancellation/cc-1/decision',
      // The stage the dialog's figure came from goes with the approval; no amount does.
      body: { decision: 'approve', note: 'แจ้งลูกค้าแล้ว', expected_stage: 'in_progress' },
    },
  ]);
  assert.deepEqual(ui.events, ['pending-work', 'success']);
});

test('an approval before production starts says so to the API', async () => {
  const ui = cancellation(
    viewOf({ current: cancellationRow(), preview: { ...OPEN_PREVIEW, productionStage: 'not_started', refundAmount: 240 } }),
  );
  dialog(ui.draw()).props.onConfirm();
  await settle();
  assert.deepEqual(ui.posts[0].body, { decision: 'approve', expected_stage: 'not_started' });
});

test('when production moved on before the approval, the refusal is shown, the card is read again and nothing counts as done', async () => {
  const refusal = 'สถานะงานผลิตเปลี่ยนไปแล้ว ยอดคืนจึงเปลี่ยน กรุณาตรวจยอดใหม่แล้วยืนยันอีกครั้ง';
  const ui = cancellation(viewOf({ current: cancellationRow() }), { fail: refusal });
  ui.draw();
  const before = ui.peek(SLOT.reload);
  button(ui.draw(), 'อนุมัติยกเลิก').props.onClick();
  dialog(ui.draw()).props.onConfirm();
  // ConfirmDialog closes itself with the confirmation, as it calls onCancel after onConfirm.
  dialog(ui.draw()).props.onCancel();
  await settle();
  const tree = ui.draw();
  assert.deepEqual(
    elements(tree).filter((node) => node.props?.role === 'alert').map(text),
    [refusal],
  );
  assert.equal(ui.peek(SLOT.reload), before + 1, 'the view is loaded again');
  assert.equal(dialog(tree).props.isOpen, false, 'the employee must open the dialog and confirm again');
  assert.ok(button(tree, 'อนุมัติยกเลิก'), 'the request is still to be decided');
  assert.deepEqual(ui.events, []);
});

test('another refusal of a decision does not read the card again', async () => {
  const ui = cancellation(viewOf({ current: cancellationRow() }), { fail: 'คำขอยกเลิกนี้ได้รับการพิจารณาไปแล้ว' });
  ui.draw();
  const before = ui.peek(SLOT.reload);
  dialog(ui.draw()).props.onConfirm();
  await settle();
  assert.equal(ui.peek(SLOT.reload), before);
});

test('before production starts the dialog says the job is cancelled and the refund is in full', () => {
  const ui = cancellation(
    viewOf({ current: cancellationRow(), preview: { ...OPEN_PREVIEW, productionStage: 'not_started', refundAmount: 240 } }),
  );
  const words = text(dialog(ui.draw()));
  assert.match(words, /งานผลิตถูกยกเลิกและคืนยอดจองวัตถุดิบ/);
  assert.match(words, /โอนคืน 240\.00 บาท แล้วมาบันทึกที่นี่/);
});

// --- TASK-0459: the shop is later than it told the customer -------------------

const LATE = {
  ...OPEN_PREVIEW,
  lateReason: 'production',
  promisedDate: '2027-01-15',
  paidDate: null,
  refundAmount: 240,
};

test('a late shop: the card gives the reason, both days and the whole amount, with no half rule', () => {
  const ui = cancellation(
    viewOf({ current: cancellationRow({ createdAt: '2027-01-18T03:00:00.000Z' }), preview: LATE }),
    { props: { actionSlot: SLOT_NODE } },
  );
  const words = text(ui.draw());
  assert.match(words, /ร้านช้ากว่าวันที่แจ้งแจ้งครั้งแรก 15 ม\.ค\. 2570ลูกค้าขอยกเลิก 18 ม\.ค\. 2570โอนคืนเต็มจำนวน240\.00 บาท/);
  assert.doesNotMatch(words, /50%/);
  assert.match(text(dialog(ui.draw())), /โอนคืน 240\.00 บาท แล้วมาบันทึกที่นี่ต้องไปปิดงานที่เมนูผลิตสินค้า/);
});

test('finished goods not sent within 7 days can be approved, and the stage goes with the approval', async () => {
  const ui = cancellation(
    viewOf({
      current: cancellationRow(),
      preview: { ...LATE, lateReason: 'dispatch', productionStage: 'produced', paidDate: '2027-01-05' },
    }),
  );
  const tree = ui.draw();
  assert.match(text(tree), /ร้านส่งช้าเกิน 7 วันชำระครบ 5 ม\.ค\. 2570 ยังไม่ได้ส่ง/);
  assert.match(text(dialog(tree)), /วัตถุดิบที่ใช้ไปแล้วไม่คืนสต็อก/);
  dialog(tree).props.onConfirm();
  await settle();
  assert.equal(ui.posts[0].body.expected_stage, 'produced');
});

test('goods finished in time say so and leave only the rejection', () => {
  const tree = cancellation(
    viewOf({ current: cancellationRow(), preview: { canRequest: false, blocked: 'produced', promisedDate: '2027-01-15' } }),
  ).draw();
  assert.match(text(tree), /ผลิตเสร็จทันกำหนด อนุมัติยกเลิกไม่ได้/);
  assert.deepEqual(ofType(tree, 'button').map(text), ['ปฏิเสธคำขอ']);
});

test('a prepared parcel stops the approval, with a way to the parcel page', async () => {
  const ui = cancellation(viewOf({ current: cancellationRow(), preview: { ...LATE, productionStage: 'produced' } }), {
    seed: { [SLOT.data]: { code: 'CU1', jobOrderId: 'j', storeOrderId: 'st/1', view: viewOf({ current: cancellationRow(), preview: LATE }) } },
    fail: 'ต้องยกเลิกพัสดุที่เตรียมไว้ก่อน',
  });
  dialog(ui.draw()).props.onConfirm();
  await settle();
  const [alert] = elements(ui.draw()).filter((node) => node.props?.role === 'alert');
  assert.equal(text(alert), 'ต้องยกเลิกพัสดุที่เตรียมไว้ก่อน ไปหน้าจัดส่ง');
  assert.equal(ofType(alert, 'a')[0].props.href, '/admin/store-fulfillment?orderId=st%2F1');
});

test('no request yet and the shop is late: everything would go back', () => {
  const words = text(cancellation(viewOf({ canRequest: true, preview: LATE })).draw());
  assert.match(words, /ร้านช้ากว่าวันที่แจ้ง ถ้ายกเลิกคืนเต็ม 240\.00 บาท/);
  assert.doesNotMatch(words, /50%/);
});

test('rejecting sends the decision at once, and a second click while it runs sends nothing more', async () => {
  const ui = cancellation(viewOf({ current: cancellationRow() }));
  const reject = button(ui.draw(), 'ปฏิเสธคำขอ');
  reject.props.onClick();
  reject.props.onClick();
  await settle();
  assert.deepEqual(ui.posts, [{ url: '/custom-cancellation/cc-1/decision', body: { decision: 'reject' } }]);
});

test('a pending request on goods already produced can only be rejected', () => {
  const ui = cancellation(
    viewOf({ current: cancellationRow(), preview: { canRequest: false, blocked: 'produced' } }),
  );
  const tree = ui.draw();
  assert.deepEqual(ofType(tree, 'button').map(text), ['ปฏิเสธคำขอ']);
  assert.match(text(tree), /ผลิตเสร็จแล้ว อนุมัติยกเลิกไม่ได้/);
});

test('recording the transfer sends the reference and the day, and never an amount', async () => {
  const ui = cancellation(viewOf({ current: APPROVED, preview: CLOSED }), {
    seed: { [SLOT.transfer]: { reference: ' 2026112600451 ', date: '2026-11-26' } },
  });
  const tree = ui.draw();
  assert.match(text(tree), /โอนคืน 120\.00 บาท/);
  assert.match(text(tree), /เข้าบัญชี สมหญิง ใจดี · กสิกรไทย · 123-4-56789-0/);
  const [job] = ofType(tree, 'a');
  assert.equal(job.props.href, '/admin/job-orders?jobId=job%2F1');
  assert.equal(text(button(tree, 'บันทึกการโอนคืน 120.00 บาท')), 'บันทึกการโอนคืน 120.00 บาท');
  submit(tree);
  await settle();
  assert.deepEqual(ui.posts, [
    {
      url: '/custom-cancellation/cc-1/refund',
      body: { reference: '2026112600451', transferred_at: '2026-11-26T00:00:00.000Z' },
    },
  ]);
});

test('the transfer is not sent without a reference', () => {
  const ui = cancellation(viewOf({ current: APPROVED, preview: CLOSED }));
  submit(ui.draw());
  assert.deepEqual(ui.posts, []);
  assert.match(text(ui.draw()), /กรุณากรอกเลขอ้างอิงการโอนจากสลิป/);
});

test('the transfer day is a DateField up to today, and an empty day is not sent (TASK-0392 A4)', () => {
  const ui = cancellation(viewOf({ current: APPROVED, preview: CLOSED }), {
    seed: { [SLOT.transfer]: { reference: '2026112600451', date: '' } },
  });
  const tree = ui.draw();
  assert.equal(ofType(tree, 'input').filter((node) => node.props.type === 'date').length, 0);
  const [field] = ofType(tree, 'date-field');
  assert.equal(field.props.label, 'วันที่โอน');
  assert.equal(field.props.required, true);
  assert.match(field.props.max, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(field.props.presets.map((preset) => preset.label).join(' · '), 'วันนี้ · เมื่อวาน');
  // DateField reports '' for a typed day after max (TASK-0391 D3), so the form sees an empty day.
  submit(tree);
  assert.deepEqual(ui.posts, []);
  assert.match(text(ui.draw()), /กรุณาเลือกวันที่โอน/);
});

test('the transfer form needs the receipt permission as well as the reject one', () => {
  const ui = cancellation(viewOf({ current: APPROVED, preview: CLOSED }), {
    permissions: ['sale_orders:view', 'sale_orders:reject'],
  });
  const tree = ui.draw();
  assert.equal(ofType(tree, 'form').length, 0);
  assert.equal(ofType(tree, 'input').length, 0);
  assert.equal(ofType(tree, 'button').length, 0);
  assert.match(text(tree), /ต้องมีสิทธิ์ยกเลิกในเมนูใบสั่งขาย\s+และสิทธิ์เพิ่มในเมนูใบเสร็จรับเงิน จึงจะบันทึกการโอนคืนได้/);
  // The amount owed stays readable.
  assert.match(text(tree), /โอนคืน 120\.00 บาท/);
  // The receipt permission alone reads nothing (D7).
  assert.equal(
    cancellation(viewOf({ current: APPROVED, preview: CLOSED }), {
      permissions: ['sale_orders:view', 'payment_receipts:add'],
    }).draw(),
    null,
  );
});

test('no job warning when production had not started at approval', () => {
  const ui = cancellation(
    viewOf({ current: { ...APPROVED, productionStage: 'not_started' }, preview: CLOSED }),
  );
  assert.doesNotMatch(text(ui.draw()), /ยังเปิดอยู่/);
});

// TASK-0373 R5 (D21): the line follows the job's status now, whatever the refund's state.
test('the open-job line shows while the job is in_progress, owed or refunded, and goes once it is closed', () => {
  const refund = { reference: '2026112600451', transferredAt: '2026-11-26T00:00:00.000Z', recordedAt: '2026-11-26T05:00:00.000Z', paymentReceiptId: 'pr-1' };
  const states = { owed: {}, refunded: { refundDue: false, refund }, nothing: { refundAmount: 0, refundDue: false } };
  for (const [name, state] of Object.entries(states)) {
    const draw = (jobOrderStatus) =>
      text(cancellation(viewOf({ preview: CLOSED, current: { ...APPROVED, ...state, jobOrderStatus } })).draw());
    assert.match(draw('in_progress'), /งานผลิต JO256911260007 ยังเปิดอยู่และถือยอดจองวัตถุดิบ/, name);
    for (const closed of ['cancelled', 'completed']) {
      assert.doesNotMatch(draw(closed), /ยังเปิดอยู่/, `${name} ${closed}`);
    }
  }
});

test('finished states: refunded, nothing to refund, rejected, produced', () => {
  const refunded = cancellation(
    viewOf({
      preview: CLOSED,
      current: {
        ...APPROVED,
        refundDue: false,
        refund: { reference: '2026112600451', transferredAt: '2026-11-26T00:00:00.000Z', recordedAt: '2026-11-26T05:00:00.000Z', paymentReceiptId: 'pr-1' },
      },
    }),
  ).draw();
  assert.match(text(refunded), /โอนคืน 120\.00 บาท เมื่อ .* · อ้างอิง 2026112600451/);
  // The job APPROVED left running is still open, so its line stays after the refund (D21).
  assert.deepEqual(ofType(refunded, 'a').map((node) => node.props.href), [
    '/admin/payment-receipts',
    '/admin/job-orders?jobId=job%2F1',
  ]);
  assert.deepEqual(ofType(refunded, 'badge').map(text), ['ยกเลิกแล้ว', 'โอนคืนแล้ว']);
  assert.equal(ofType(refunded, 'button').length, 0);

  const nothing = cancellation(
    viewOf({ preview: CLOSED, current: { ...APPROVED, paidAmount: 0, refundAmount: 0, refundDue: false } }),
  ).draw();
  assert.match(text(nothing), /ไม่มียอดที่ต้องคืน/);
  assert.match(text(nothing), /งานผลิต JO256911260007 ยังเปิดอยู่และถือยอดจองวัตถุดิบ/);
  assert.equal(ofType(nothing, 'form').length, 0);

  const rejected = cancellationRow({ status: 'rejected', decidedAt: '2026-11-26T04:00:00.000Z', decisionNote: 'ลูกค้าตกลงรับสินค้าตามเดิม' });
  const again = cancellation(viewOf({ canRequest: true, history: [rejected] })).draw();
  assert.match(text(again), /ปฏิเสธเมื่อ .* · หมายเหตุ: ลูกค้าตกลงรับสินค้าตามเดิม/);
  assert.deepEqual(ofType(again, 'button').map(text), ['บันทึกคำขอยกเลิกแทนลูกค้า']);

  const produced = cancellation(viewOf({ preview: { canRequest: false, blocked: 'produced' } })).draw();
  assert.match(text(produced), /งานนี้ผลิตเสร็จแล้ว ยกเลิกไม่ได้/);
  assert.equal(ofType(produced, 'button').length, 0);
});

// --- TASK-0383: the page's top card, the request dialog and what is reported --

const SLOT_NODE = { id: 'slot' };
const portals = (tree) => ofType(tree, 'portal');

test('a request to decide is drawn in the top card, in three parts, and nothing stays below', () => {
  const ui = cancellation(viewOf({ current: cancellationRow() }), { props: { actionSlot: SLOT_NODE } });
  const tree = ui.draw();
  const [portal] = portals(tree);
  assert.equal(portal.props.target, SLOT_NODE);
  const card = portal.props.children;
  assert.match(text(card), /^ลูกค้าขอยกเลิก รอคุณอนุมัติ/);
  assert.match(text(card), /ระหว่างนี้รับเงิน ผลิต และส่งของไม่ได้/);
  assert.match(text(card), /เริ่มผลิตแล้วโอนคืน 50% ของ 240\.00 บาท120\.00 บาท/);
  assert.equal(elements(card).filter((node) => node.props?.className === 'ka-so-cc__col' || node.props?.className === 'ka-so-cc__col ka-so-cc__col--calc').length, 3);
  assert.deepEqual(ofType(card, 'button').map(text), ['อนุมัติยกเลิก', 'ปฏิเสธคำขอ']);
  // Only the confirmation dialog is left outside the card.
  assert.equal(ofType(tree, 'section').length, 1);
  assert.equal(dialog(tree).props.confirmLabel, 'อนุมัติยกเลิก');
});

test('a transfer to record goes to the top card; a finished cancellation stays in place', () => {
  const owed = cancellation(viewOf({ current: APPROVED, preview: CLOSED }), { props: { actionSlot: SLOT_NODE } }).draw();
  assert.equal(portals(owed).length, 1);
  assert.match(text(portals(owed)[0]), /รอบันทึกการโอนคืนให้ลูกค้า/);
  assert.ok(button(owed, 'บันทึกการโอนคืน 120.00 บาท'));

  const refunded = cancellationRow({ ...APPROVED, refundDue: false, refund: { reference: '1', transferredAt: '2026-11-27T00:00:00.000Z' } });
  const done = cancellation(viewOf({ current: refunded, preview: CLOSED }), { props: { actionSlot: SLOT_NODE } }).draw();
  assert.equal(portals(done).length, 0);
  assert.match(text(done), /^การยกเลิกคำขอ/);
});

test('with the dialog, the block has no request button and the form opens in a dialog that sends the same body', async () => {
  const closed = cancellation(viewOf({ canRequest: true }), { props: { requestInDialog: true } }).draw();
  assert.equal(ofType(closed, 'button').length, 0);
  assert.match(text(closed), /บันทึกคำขอแทนลูกค้าได้จากเมนู ⋯ ด้านบน/);
  assert.equal(ofType(closed, 'modal')[0].props.isOpen, false);

  const ui = cancellation(viewOf({ canRequest: true }), {
    props: { requestInDialog: true },
    seed: { [SLOT.formOpen]: true, [SLOT.reason]: ' เปลี่ยนใจ ', [SLOT.account]: { name: 'ก', bank: 'ข', number: '1' } },
  });
  const tree = ui.draw();
  const modal = ofType(tree, 'modal')[0];
  assert.equal(modal.props.isOpen, true);
  assert.match(modal.props.title, /^บันทึกคำขอยกเลิกแทนลูกค้า CU256911260003/);
  // The form is inside the dialog, not in the block.
  assert.equal(ofType(modal, 'form').length, 1);
  assert.equal(ofType(tree, 'form').length, 1);
  submit(tree);
  await settle();
  assert.deepEqual(ui.posts, [
    {
      url: '/custom-cancellation/requests/cr-1',
      body: { reason: 'เปลี่ยนใจ', refund_account_name: 'ก', refund_account_bank: 'ข', refund_account_number: '1' },
    },
  ]);
});

test('the page is told whether a request waits, a transfer is owed and a request may be filed', () => {
  const told = [];
  const run = (view) => {
    const effects = [];
    const ui = cancellation(view, { props: { onState: (state) => told.push(state) } });
    ui.hooks.useEffect = (effect) => effects.push(effect);
    ui.draw();
    for (const effect of effects) effect();
  };
  run(viewOf({ current: cancellationRow() }));
  run(viewOf({ current: APPROVED, preview: CLOSED }));
  run(viewOf({ canRequest: true }));
  assert.deepEqual(plain(told), [
    { pending: true, refundDue: false, canRequest: false },
    { pending: false, refundDue: true, canRequest: false },
    { pending: false, refundDue: false, canRequest: true },
  ]);
});

/** Effects run as React runs them: on the first draw and when one of their dependencies changed. */
function withEffects(hooks) {
  const last = [];
  const queue = [];
  let at = 0;
  const begin = hooks.begin;
  hooks.begin = () => {
    begin();
    at = 0;
  };
  hooks.useEffect = (effect, deps) => {
    const slot = at++;
    const before = last[slot];
    if (!deps || !before || deps.some((dep, i) => !Object.is(dep, before[i]))) queue.push(effect);
    last[slot] = deps;
  };
  return () => {
    while (queue.length) queue.shift()();
  };
}

test('review F1: money received elsewhere on the page has the cancellation read again, and nothing else does', () => {
  const ui = cancellation(viewOf({ canRequest: true }), { props: { refresh: 0 } });
  const flush = withEffects(ui.hooks);
  ui.draw();
  flush();
  assert.deepEqual(ui.gets, ['/sale-order/so-1/custom']);
  ui.draw();
  flush();
  assert.equal(ui.gets.length, 1);
  ui.draw({ refresh: 1 });
  flush();
  assert.deepEqual(ui.gets, ['/sale-order/so-1/custom', '/sale-order/so-1/custom']);
});

test('review F3: after a decision the heading takes focus, with the fold around it opened first', async () => {
  let served = viewOf({ current: cancellationRow() });
  const ui = cancellation(served, {
    props: { actionSlot: SLOT_NODE },
    answer: (url) => (url.endsWith('/custom') ? { customRequestId: 'cr-1', code: 'CU1', jobOrderId: null } : served),
  });
  const flush = withEffects(ui.hooks);
  let tree = ui.draw();
  flush();
  await settle();
  tree = ui.draw();
  flush();
  button(tree, 'ปฏิเสธคำขอ').props.onClick();
  served = viewOf({ canRequest: true, history: [cancellationRow({ status: 'rejected', decidedAt: '2026-11-26T04:00:00.000Z' })] });
  await settle();
  ui.draw();
  flush();
  await settle();
  await settle();
  tree = ui.draw();
  // Decided: the block left the top card for the Custom card, which a phone keeps folded.
  assert.equal(portals(tree).length, 0);
  const heading = ofType(tree, 'h3')[0];
  const fold = { open: false };
  const seen = {};
  heading.props.ref.current = { closest: () => fold, focus: () => (seen.openWhenFocused = fold.open) };
  flush();
  assert.equal(seen.openWhenFocused, true);
});

test('review F9: in the top card a failed reload still says so and offers another try', () => {
  const ui = cancellation(viewOf({ current: cancellationRow() }), {
    props: { actionSlot: SLOT_NODE },
    seed: { 1: 'โหลดข้อมูลไม่สำเร็จ' },
  });
  const card = portals(ui.draw())[0];
  const alert = elements(card).find((node) => node.props?.role === 'alert');
  assert.ok(alert);
  assert.match(text(alert), /โหลดข้อมูลไม่สำเร็จ/);
  assert.ok(button(card, 'โหลดใหม่'));
});

test('review F10: a rejected request that may be filed again points to the ⋯ menu when the form is a dialog', () => {
  const rejected = cancellationRow({ status: 'rejected', decidedAt: '2026-11-26T04:00:00.000Z' });
  const tree = cancellation(viewOf({ canRequest: true, history: [rejected] }), { props: { requestInDialog: true } }).draw();
  assert.match(text(tree), /ปฏิเสธคำขอแล้ว/);
  assert.match(text(tree), /บันทึกคำขอแทนลูกค้าได้จากเมนู ⋯ ด้านบน/);
  assert.equal(ofType(tree, 'button').length, 0);
  const closed = cancellation(viewOf({ canRequest: false, history: [rejected] }), { props: { requestInDialog: true } }).draw();
  assert.doesNotMatch(text(closed), /เมนู ⋯/);
});

// --- The sale order list: work that waits ------------------------------------

/** The list page's queue card (TASK-0384 R3); slot 0 holds the loaded queue, slot 1 whether it is expanded. */
function queueCard(queue, { permissions = ['sale_orders:reject'], expanded = false, props = {} } = {}) {
  const hooks = stateful({ 0: queue, 1: expanded });
  const calls = [];
  const effects = [];
  hooks.useEffect = (effect) => effects.push(effect);
  const load = sourceLoader({
    react: { useEffect: (...args) => hooks.useEffect(...args), useState: (initial) => hooks.useState(initial) },
    'react/jsx-runtime': jsxRuntime,
    'next/link': 'a',
    '@/lib/axios': {
      get: (url, config) => {
        calls.push({ url, params: plain(config?.params) });
        return new Promise(() => {});
      },
    },
    '@/hooks/usePermissions': {
      usePermissions: () => ({ can: (menu, action = 'view') => permissions.includes(`${menu}:${action}`) }),
    },
    '@/components/StatusBadge': 'badge',
  });
  const Component = load('src/app/admin/sale-orders/components/custom-cancellation-queue.tsx').default;
  const draw = () => {
    hooks.begin();
    effects.length = 0;
    return Component(props);
  };
  const runEffects = () => effects.forEach((effect) => effect());
  return { draw, runEffects, calls, hooks };
}
const queueRow = (n, set = {}) => ({
  ...cancellationRow({ id: `cc-${n}`, ...set }),
  customRequestCode: `CU${n}`,
  saleOrderId: `so-${n}`,
  saleOrderCode: `SO${n}`,
  buyerName: 'ลูกค้า',
});
const queueOf = (count, total = count) => ({ data: Array.from({ length: count }, (_, i) => queueRow(i + 1)), meta: { total } });

test('the queue card is absent with nothing waiting, after a failed load, and without the reject permission', () => {
  const totals = [];
  for (const [queue, permissions] of [
    [{ data: [], meta: { total: 0 } }, undefined],
    [null, undefined],
    [queueOf(1), []],
    // Seeing sale orders is not enough (D7).
    [queueOf(1), ['sale_orders:view']],
  ]) {
    const ui = queueCard(queue, { permissions, props: { onTotal: (total) => totals.push(total) } });
    assert.equal(ui.draw(), null);
    ui.runEffects();
    if (permissions) assert.deepEqual(ui.calls, []);
  }
  // The page's summary card falls back to the ready goods.
  assert.deepEqual(totals, [0, 0, 0, 0]);
});

test('the queue card links each sale order, says what it waits for and never shows an account', () => {
  const totals = [];
  const ui = queueCard(
    { data: [queueRow(1), queueRow(2, { status: 'approved', refundAmount: 50, refundDue: true })], meta: { total: 2 } },
    { props: { onTotal: (total) => totals.push(total) } },
  );
  const tree = ui.draw();
  ui.runEffects();
  assert.deepEqual(totals, [2]);
  assert.deepEqual(plain(ui.calls), [{ url: '/custom-cancellation', params: { queue: 'open', limit: 5 } }]);
  assert.equal(text(ofType(tree, 'h2')[0]), 'คำขอยกเลิก Custom ที่ต้องจัดการ');
  assert.deepEqual(ofType(tree, 'badge').map(text), ['รอพิจารณา', 'อนุมัติแล้ว · รอโอนคืน']);
  const links = ofType(tree, 'a').map((node) => [text(node), node.props.href]);
  assert.deepEqual(links, [
    ['SO1', '/admin/sale-orders/so-1'],
    ['พิจารณาคำขอ', '/admin/sale-orders/so-1'],
    ['SO2', '/admin/sale-orders/so-2'],
    ['บันทึกการโอนคืน', '/admin/sale-orders/so-2'],
  ]);
  const rows = ofType(tree, 'li').map(text);
  assert.match(rows[0], /คำขอ CU1/);
  assert.doesNotMatch(rows[0], /฿/);
  assert.match(rows[1], /฿50\.00/);
  assert.match(text(tree), /แสดง 2 จาก 2 รายการ เรียงจากคำขอเก่าสุด/);
  assert.equal(button(tree, 'ดูทั้งหมด'), undefined);
  // D7 of TASK-0217: the queue carries the customer's account; the card leaves it out.
  assert.doesNotMatch(text(tree), /123-4-56789-0|สมหญิง|กสิกรไทย/);
});

test('the queue card shows five of seven, opens all seven in place and closes back (Q2)', () => {
  const ui = queueCard(queueOf(7));
  let tree = ui.draw();
  assert.equal(ofType(tree, 'li').length, 5);
  assert.match(text(tree), /แสดง 5 จาก 7 รายการ/);
  button(tree, 'ดูทั้งหมด').props.onClick();
  tree = ui.draw();
  ui.runEffects();
  // Expanded: the whole queue is asked for, then drawn in the same card.
  assert.deepEqual(ui.calls.at(-1).params, { queue: 'open', limit: 7 });
  assert.equal(ofType(tree, 'li').length, 7);
  assert.match(text(tree), /แสดง 7 จาก 7 รายการ/);
  assert.equal(button(tree, 'แสดงน้อยลง').props['aria-expanded'], true);
  button(tree, 'แสดงน้อยลง').props.onClick();
  tree = ui.draw();
  assert.equal(ofType(tree, 'li').length, 5);
  assert.ok(button(tree, 'ดูทั้งหมด'));
});

test('the expanded queue card stops at fifty and says so', () => {
  const ui = queueCard(queueOf(50, 80), { expanded: true });
  const tree = ui.draw();
  ui.runEffects();
  assert.deepEqual(ui.calls.at(-1).params, { queue: 'open', limit: 50 });
  assert.match(text(tree), /แสดง 50 จาก 80 รายการ/);
});

test('on a phone the queue card is a fold row the page opens and closes', () => {
  const asked = [];
  const ui = queueCard(queueOf(2), { props: { open: false, onOpenChange: (open) => asked.push(open) } });
  const tree = ui.draw();
  const fold = ofType(tree, 'button').find((node) => node.props['aria-controls'] === 'cancel-queue-body' && node.props.className === 'ka-so-tg');
  assert.equal(fold.props['aria-expanded'], false);
  assert.match(text(fold), /คำขอยกเลิก Custom/);
  fold.props.onClick();
  assert.deepEqual(asked, [true]);
  assert.equal(tree.props['data-open'], undefined);
});

// --- The parcel page: a Custom order coming back ------------------------------

function returnCard(returns, { canEdit = true, orderStatus = 'paid' } = {}) {
  const posts = [];
  const holder = { current: stateful() };
  const card = holder.current;
  const form = stateful();
  let changed = 0;
  const load = sourceLoader(
    {
      react: reactFor(holder),
      'react/jsx-runtime': jsxRuntime,
      '@/lib/axios': {
        post: async (url, body) => {
          posts.push({ url, body: plain(body) });
          return { data: {} };
        },
      },
      '@/hooks/useNow': { useNow: () => Date.parse('2026-11-26T05:00:00.000Z') },
      '@/lib/api-error': { getApiErrorMessage: (error) => error.message },
      '@/components/ConfirmDialog': 'confirm',
      '@/components/CustomSelect': 'select',
      './cancellation-card': { RefundPanel: 'refund-panel' },
    },
    {
      crypto: { randomUUID: () => '11111111-1111-4111-8111-111111111111' },
      document: { getElementById: () => null },
    },
  );
  const Component = load('src/app/admin/store-fulfillment/components/return-card.tsx').default;
  const draw = () => {
    holder.current = card;
    card.begin();
    return Component({
      storeOrderId: 'order-1',
      orderStatus,
      returns,
      canEdit,
      onChanged: () => {
        changed += 1;
      },
    });
  };
  // The Custom form is its own component inside the card.
  const drawForm = () => {
    const node = elements(draw()).find((item) => typeof item.type === 'function');
    if (!node) return null;
    holder.current = form;
    form.begin();
    return node.type(node.props);
  };
  return { draw, drawForm, posts, changed: () => changed };
}
const LINE = {
  saleOrderListId: 'line-1',
  productName: 'แก้วสั่งผลิต',
  unitPrice: 120,
  purchasedQty: 10,
  deliveredQty: 10,
  returnedQty: 0,
  returnableQty: 10,
};
// Shipped more than 30 days before the clock above.
const RECEIVED = [{ source: 'parcel', date: '2026-10-01T04:00:00.000Z' }];
const customReturns = (set = {}) => ({
  custom: { canReturn: true, returned: false, refundAmount: 1200 },
  lines: [LINE],
  receivedDates: RECEIVED,
  returns: [],
  ...set,
});

test('the Custom return card keeps the dates, drops the 30-day warning and the store form, and says what may come back', () => {
  const ui = returnCard(customReturns());
  const tree = ui.draw();
  assert.match(text(tree), /ส่งพัสดุ .* · ผ่านมา 56 วัน/);
  assert.doesNotMatch(text(tree), /ผ่านมาเกิน 30 วันแล้ว/);
  assert.match(text(tree), /งานสั่งผลิตรับคืนได้เฉพาะสินค้าชำรุด หรือผลิตไม่ตรงแบบที่อนุมัติ/);
  assert.doesNotMatch(text(tree), /บันทึกรับคืนสินค้า|นำกลับเข้าสต็อกพร้อมขาย/);
  const form = ui.drawForm();
  assert.match(text(form), /คืนเงิน 1,200\.00 บาท/);
  const radios = ofType(form, 'input').filter((node) => node.props.type === 'radio');
  assert.deepEqual(radios.map((node) => node.props.checked), [false, false]);
  assert.equal(ofType(form, 'fieldset').length, 1);
  assert.match(text(ofType(form, 'legend')[0]), /กรณีที่รับคืน/);
});

test('the Custom form is absent when the order cannot be returned, is not paid, or the employee cannot edit', () => {
  assert.equal(returnCard(customReturns({ custom: { canReturn: false, returned: true, refundAmount: 0 } })).drawForm(), null);
  assert.equal(returnCard(customReturns(), { orderStatus: 'cancelled' }).drawForm(), null);
  assert.equal(returnCard(customReturns(), { canEdit: false }).drawForm(), null);
});

test('a Custom order not yet shipped in full says when it can be returned, and has no form', () => {
  const NOT_YET = /รับคืนงานสั่งผลิตได้เมื่อจัดส่งครบทุกชิ้นแล้ว/;
  const partly = returnCard(customReturns({ custom: { canReturn: false, returned: false, refundAmount: 1200 } }));
  assert.match(text(partly.draw()), NOT_YET);
  assert.equal(partly.drawForm(), null);
  // Not once it can be returned, nor once it has been.
  assert.doesNotMatch(text(returnCard(customReturns()).draw()), NOT_YET);
  const returned = returnCard(
    customReturns({
      custom: { canReturn: false, returned: true, refundAmount: 0 },
      returns: [{ returnId: 'ret-1', reason: 'defective', note: null, goodsReturned: true, createdBy: 'e', createdAt: '2026-11-26T03:00:00.000Z', items: [], refund: null }],
    }),
  );
  assert.doesNotMatch(text(returned.draw()), NOT_YET);
  // A Store order never shows it.
  assert.doesNotMatch(text(returnCard({ lines: [LINE], receivedDates: RECEIVED, returns: [] }).draw()), NOT_YET);
});

test('the Custom form asks for the case first and takes the account whole or not at all', () => {
  const ui = returnCard(customReturns());
  button(ui.drawForm(), 'บันทึกรับคืน').props.onClick();
  let form = ui.drawForm();
  assert.equal(ofType(form, 'confirm')[0].props.isOpen, false);
  assert.match(text(form), /กรุณาเลือกกรณีที่รับคืน/);

  const radios = ofType(form, 'input').filter((node) => node.props.type === 'radio');
  radios[1].props.onChange();
  const name = ofType(ui.drawForm(), 'input').find((node) => node.props.maxLength === 120);
  name.props.onChange({ target: { value: 'สมหญิง ใจดี' } });
  button(ui.drawForm(), 'บันทึกรับคืน').props.onClick();
  form = ui.drawForm();
  assert.equal(ofType(form, 'confirm')[0].props.isOpen, false);
  assert.match(text(form), /กรอกบัญชีรับเงินคืนให้ครบทั้งสามช่อง หรือเว้นว่างทั้งหมด/);
  assert.deepEqual(ui.posts, []);
});

test('the Custom form posts to the Custom route with only its own fields, after the dialog', async () => {
  const ui = returnCard(customReturns());
  let form = ui.drawForm();
  ofType(form, 'input').filter((node) => node.props.type === 'radio')[1].props.onChange();
  ofType(form, 'input').find((node) => node.props.type === 'checkbox').props.onChange({ target: { checked: true } });
  ofType(form, 'textarea')[0].props.onChange({ target: { value: ' ลายไม่ตรง ' } });
  button(ui.drawForm(), 'บันทึกรับคืน').props.onClick();
  assert.deepEqual(ui.posts, [], 'the button opens the dialog');
  form = ui.drawForm();
  const confirm = ofType(form, 'confirm')[0];
  assert.equal(confirm.props.isOpen, true);
  assert.match(confirm.props.message, /คืนเงิน 1,200\.00 บาท ร้านเป็นผู้โอนคืนเอง/);
  assert.match(confirm.props.message, /ย้อนกลับไม่ได้ และรับคืนได้ครั้งเดียวต่อคำสั่งซื้อ/);
  confirm.props.onConfirm();
  confirm.props.onConfirm();
  await settle();
  assert.deepEqual(ui.posts, [
    {
      url: '/fulfillment/returns/orders/order-1/custom',
      body: {
        return_reference: '11111111-1111-4111-8111-111111111111',
        reason: 'not_as_approved',
        note: 'ลายไม่ตรง',
        goods_returned: true,
      },
    },
  ]);
  assert.equal(ui.changed(), 1);
});

test('a stated account goes with the Custom return, all three fields', async () => {
  const ui = returnCard(customReturns());
  ofType(ui.drawForm(), 'input').filter((node) => node.props.type === 'radio')[0].props.onChange();
  for (const [index, value] of ['สมหญิง ใจดี', 'กสิกรไทย', '123-4-56789-0'].entries()) {
    ofType(ui.drawForm(), 'input').filter((node) => node.props.className === 'ka-input')[index].props.onChange({ target: { value } });
  }
  button(ui.drawForm(), 'บันทึกรับคืน').props.onClick();
  ofType(ui.drawForm(), 'confirm')[0].props.onConfirm();
  await settle();
  assert.deepEqual(ui.posts[0].body, {
    return_reference: '11111111-1111-4111-8111-111111111111',
    reason: 'defective',
    goods_returned: false,
    refund_account_name: 'สมหญิง ใจดี',
    refund_account_bank: 'กสิกรไทย',
    refund_account_number: '123-4-56789-0',
  });
});

test('a recorded Custom return shows its own reason, whether the goods are back, and the Custom refund panel', () => {
  const record = (set) => ({
    returnId: 'ret-1',
    reason: 'wrong_item',
    note: null,
    goodsReturned: true,
    createdBy: 'emp-1',
    createdAt: '2026-11-26T03:00:00.000Z',
    items: [{ productName: 'แก้วสั่งผลิต', quantity: 10, unitPrice: 120, restocked: false }],
    refund: { refundId: 'rf-1' },
    ...set,
  });
  const ui = returnCard(
    customReturns({ custom: { canReturn: false, returned: true, refundAmount: 0 }, returns: [record()] }),
  );
  const tree = ui.draw();
  assert.match(text(tree), /รับคืนเมื่อ .* · ผลิตไม่ตรงแบบที่อนุมัติ/);
  assert.match(text(tree), /แก้วสั่งผลิต × 10 · ได้รับของกลับแล้ว · ไม่นำกลับเข้าสต็อก/);
  const [panel] = ofType(tree, 'refund-panel');
  assert.equal(panel.props.title, 'การคืนเงินงานสั่งผลิตที่รับคืน');
  assert.equal(panel.props.customOrder, true);
  assert.equal(ui.drawForm(), null);

  const notBack = returnCard(
    customReturns({ custom: { canReturn: false, returned: true, refundAmount: 0 }, returns: [record({ reason: 'defective', goodsReturned: false })] }),
  ).draw();
  assert.match(text(notBack), /รับคืนเมื่อ .* · สินค้าชำรุด/);
  assert.match(text(notBack), /ยังไม่ได้รับของกลับ/);
});

test('a Custom return shows only what staff typed as its note, not the reason the API puts before it', () => {
  const record = (note) => ({
    returnId: 'ret-1',
    reason: 'defective',
    note,
    goodsReturned: true,
    createdBy: 'emp-1',
    createdAt: '2026-11-26T03:00:00.000Z',
    items: [],
    refund: null,
  });
  const words = (note) =>
    text(
      returnCard(
        customReturns({ custom: { canReturn: false, returned: true, refundAmount: 0 }, returns: [record(note)] }),
      ).draw(),
    );
  assert.doesNotMatch(words('สินค้าชำรุด'), /หมายเหตุ/);
  assert.match(words('สินค้าชำรุด: หูแก้วร้าว'), /หมายเหตุ: หูแก้วร้าว/);
  assert.doesNotMatch(words('สินค้าชำรุด: หูแก้วร้าว'), /หมายเหตุ: สินค้าชำรุด/);
  assert.match(words('โทรแจ้งแล้ว'), /หมายเหตุ: โทรแจ้งแล้ว/);
});

test('the store return card is as before: 30-day warning, store wording, and a form that posts items', async () => {
  const ui = returnCard({
    lines: [LINE],
    receivedDates: RECEIVED,
    returns: [
      {
        returnId: 'ret-0',
        reason: 'wrong_item',
        note: null,
        goodsReturned: null,
        createdBy: 'emp-1',
        createdAt: '2026-11-20T03:00:00.000Z',
        items: [{ productName: 'แก้ว', quantity: 1, unitPrice: 120, restocked: true }],
        refund: { refundId: 'rf-0' },
      },
    ],
  });
  let tree = ui.draw();
  assert.match(text(tree), /ผ่านมาเกิน 30 วันแล้ว/);
  assert.doesNotMatch(text(tree), /งานสั่งผลิต|ได้รับของกลับ/);
  assert.match(text(tree), /รับคืนเมื่อ .* · สินค้าไม่ตรงตามที่สั่ง/);
  assert.match(text(tree), /แก้ว × 1 · นำกลับเข้าสต็อกแล้ว/);
  const [panel] = ofType(tree, 'refund-panel');
  assert.equal(panel.props.title, 'การคืนเงินค่าสินค้าที่คืน');
  assert.equal(panel.props.customOrder, false);
  assert.equal(ui.drawForm(), null, 'no Custom form');

  ofType(tree, 'button').find((node) => node.props['aria-label'] === 'เพิ่มจำนวน').props.onClick();
  ofType(ui.draw(), 'select')[0].props.onChange('defective');
  tree = ui.draw();
  button(tree, 'บันทึกรับคืนและคืนเงิน 120.00 บาท').props.onClick();
  ofType(ui.draw(), 'confirm')[0].props.onConfirm();
  await settle();
  assert.deepEqual(ui.posts, [
    {
      url: '/fulfillment/returns/orders/order-1',
      body: {
        return_reference: '11111111-1111-4111-8111-111111111111',
        reason: 'defective',
        items: [{ sale_order_list_id: 'line-1', quantity: 1, restock: false }],
      },
    },
  ]);
});

// --- The refund panel: what a transfer refund says ----------------------------

function refundPanelText(props) {
  const load = sourceLoader({
    react: { useState: (value) => [value, () => {}] },
    'react/jsx-runtime': jsxRuntime,
    '@/models/store-fulfillment': class {},
    '@/lib/api-error': { getApiErrorMessage: (error) => String(error) },
    '@/components/StatusBadge': 'badge',
  });
  const { RefundPanel } = load('src/app/admin/store-fulfillment/components/cancellation-card.tsx');
  return text(
    RefundPanel({
      title: 'การคืนเงิน',
      refund: {
        refundId: 'rf-1',
        status: 'pending',
        refundChannel: 'manual_transfer',
        manualRefundRequired: true,
        accountRequired: false,
        amount: 1200,
        confirmedAmount: null,
        gatewayRefundId: null,
        failureReason: null,
        attempts: 0,
      },
      account: null,
      canEdit: true,
      onChanged: () => {},
      ...props,
    }),
  );
}
const PROMPTPAY = /ยอดนี้ชำระด้วยพร้อมเพย์ ผู้ให้บริการคืนเงินให้ไม่ได้ ต้องโอนคืนเข้าบัญชีลูกค้าแล้วบันทึกหลักฐานการโอนที่นี่/;
const CUSTOM_TRANSFER = /งานสั่งผลิตคืนเงินด้วยการโอนจากร้าน โอนแล้วบันทึกหลักฐานที่นี่/;

test('the refund panel keeps the PromptPay wording unless it is told the order is Custom', () => {
  for (const props of [{}, { customOrder: false }]) {
    const words = refundPanelText(props);
    assert.match(words, PROMPTPAY);
    assert.doesNotMatch(words, CUSTOM_TRANSFER);
  }
  const custom = refundPanelText({ customOrder: true });
  assert.match(custom, CUSTOM_TRANSFER);
  assert.doesNotMatch(custom, /พร้อมเพย์/);
});
