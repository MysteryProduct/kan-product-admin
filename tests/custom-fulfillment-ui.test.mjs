import { test } from 'node:test';
import assert from 'node:assert/strict';
import sourceLoader from './load-source.mjs';

// TASK-0220: the Admin decisions around a Custom order on the parcel page.
// The real components are called as functions, the way
// custom-document-links.test.mjs does it; nothing is drawn, so layout and
// focus movement are not what these tests show.

const jsx = (type, props) => ({ type, props });
const jsxRuntime = { jsx, jsxs: jsx, Fragment: 'fragment' };
// Objects made inside the loader's context are not the test's own.
const plain = (value) => JSON.parse(JSON.stringify(value));

/** Every element under a node, including what a dialog keeps in `footer`. */
function elements(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const child of node) elements(child, out);
    return out;
  }
  out.push(node);
  elements(node.props?.footer, out);
  elements(node.props?.children, out);
  return out;
}
function text(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node !== 'object') return String(node);
  if (Array.isArray(node)) return node.map(text).join('');
  return text(node.props?.children);
}
const buttons = (tree) => elements(tree).filter((node) => node.type === 'button');

/** useState that keeps its values between calls of the component. */
function stateful() {
  const slots = [];
  let at = 0;
  return {
    begin() {
      at = 0;
    },
    react: {
      useEffect: () => {},
      useId: () => 'field',
      useRef: (value) => ({ current: value }),
      useState(initial) {
        const slot = at++;
        if (!(slot in slots))
          slots[slot] = typeof initial === 'function' ? initial() : initial;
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

// --- The sale order page: "ส่งเข้าหน้าจัดส่ง" --------------------------------

const SEND = 'ส่งเข้าหน้าจัดส่ง';
const SENT = 'ส่งเข้าหน้าจัดส่งแล้ว';

function customPayment(info, permissions, status = 'paid', props = {}) {
  let state = 0;
  const load = sourceLoader({
    react: {
      useEffect: () => {},
      useRef: (value) => ({ current: value }),
      useState: (value) => [state++ === 0 ? info : value, () => {}],
    },
    'react/jsx-runtime': jsxRuntime,
    'next/link': 'a',
    '@/lib/axios': {},
    '@/hooks/usePendingWork': { refreshPendingWork: () => {} },
    '@/hooks/usePermissions': {
      usePermissions: () => ({
        can: (menu, action) => permissions.includes(`${menu}:${action}`),
      }),
    },
    '@/components/CustomSelect': 'select',
    'react-dom': { createPortal: (node, target) => ({ type: 'portal', props: { children: node, target } }) },
  });
  const Component = load(
    'src/app/admin/sale-orders/components/custom-payment.tsx',
  ).default;
  const tree = Component({ orderId: 'so-1', status, ...props });
  return {
    tree,
    words: text(tree),
    // A button that sends, whatever its wording while it is busy.
    sendButtons: buttons(tree).filter((node) => text(node).includes(SEND)),
    allButtons: buttons(tree),
  };
}
const request = (set = {}) => ({
  code: 'CU202611260001',
  status: 'produced',
  depositRequired: 20,
  depositPaid: true,
  outstanding: 0,
  jobOrderId: 'job-1',
  storeOrderId: null,
  receivingAccount: null,
  ...set,
});
const EVERY = [
  'sale_orders:approve',
  'payment_receipts:add',
  'store_fulfillment:add',
];

test('a request still in production has no send button, and says when it will', () => {
  for (const status of ['approved_for_production', 'in_production']) {
    const seen = customPayment(request({ status, outstanding: 80 }), EVERY, 'partial');
    assert.equal(seen.sendButtons.length, 0, status);
    assert.match(seen.words, /ส่งเข้าหน้าจัดส่งได้เมื่อผลิตเสร็จและชำระครบแล้ว/, status);
    assert.doesNotMatch(seen.words, /ชำระครบและผลิตเสร็จแล้ว/, status);
  }
});

test('a produced request with a balance owed has no send button, and asks for the balance first', () => {
  for (const status of ['produced', 'awaiting_balance']) {
    const seen = customPayment(request({ status, outstanding: 80 }), EVERY, 'partial');
    assert.equal(seen.sendButtons.length, 0, status);
    assert.match(seen.words, /ชำระยอดคงเหลือให้ครบก่อน จึงส่งเข้าหน้าจัดส่งได้/, status);
    // The only button is the one that records the balance.
    assert.deepEqual(seen.allButtons.map(text), ['บันทึกรับยอดคงเหลือ'], status);
  }
});

test('a produced, fully paid request shows exactly one send button to someone who may add parcels', () => {
  const seen = customPayment(request(), ['store_fulfillment:add']);
  assert.deepEqual(seen.allButtons.map(text), [SEND]);
  assert.equal(seen.sendButtons[0].props.disabled, false);
  assert.match(seen.words, /ชำระครบและผลิตเสร็จแล้ว/);
  assert.doesNotMatch(seen.words, new RegExp(SENT));
});

test('without the parcel permission the same request shows no button and says which permission is needed', () => {
  const seen = customPayment(request(), ['sale_orders:approve', 'payment_receipts:add']);
  assert.equal(seen.allButtons.length, 0);
  assert.match(seen.words, /ต้องมีสิทธิ์เพิ่มในเมนูจัดส่งพัสดุจึงจะส่งเข้าหน้าจัดส่งได้/);
});

test('a request already sent says so and has no send button', () => {
  const seen = customPayment(
    request({ status: 'ready_to_ship', storeOrderId: 'order-1' }),
    EVERY,
  );
  assert.equal(seen.allButtons.length, 0);
  assert.match(seen.words, new RegExp(SENT));
  assert.doesNotMatch(seen.words, /ชำระครบและผลิตเสร็จแล้ว/);
});

test('a cancelled sale order has no send button even when produced and paid', () => {
  const seen = customPayment(request(), EVERY, 'cancelled');
  assert.equal(seen.allButtons.length, 0);
  assert.doesNotMatch(seen.words, new RegExp(SENT));
});

// TASK-0383 Q1: what can be done now is drawn in the page's top card; the figures and links stay.
const SLOT_NODE = { id: 'slot' };
const portalOf = (tree) => elements(tree).find((node) => node.type === 'portal');

test('with the top card, the send button and the balance form go there and the figures stay in place', () => {
  const send = customPayment(request(), EVERY, 'paid', { actionSlot: SLOT_NODE });
  const portal = portalOf(send.tree);
  assert.equal(portal.props.target, SLOT_NODE);
  assert.match(text(portal), /^พร้อมส่งเข้าหน้าจัดส่ง/);
  assert.deepEqual(buttons(portal).map(text), [SEND]);
  // Outside the card: the request's figures, no button.
  const below = send.tree.props.children[0];
  assert.equal(buttons(below).length, 0);
  assert.match(text(below), /รหัสคำขอCU202611260001/);
  assert.match(text(below), /ยอดคงเหลือ฿0\.00/);

  const balance = customPayment(request({ status: 'awaiting_balance', outstanding: 80 }), EVERY, 'partial', { actionSlot: SLOT_NODE });
  assert.match(text(portalOf(balance.tree)), /^รอบันทึกรับยอดคงเหลือ/);
  assert.deepEqual(buttons(portalOf(balance.tree)).map(text), ['บันทึกรับยอดคงเหลือ']);
});

test('with nothing to do now, nothing goes to the top card', () => {
  const seen = customPayment(request({ status: 'in_production', outstanding: 80 }), EVERY, 'partial', { actionSlot: SLOT_NODE });
  assert.equal(portalOf(seen.tree), undefined);
  assert.equal(seen.allButtons.length, 0);
});

test('while a cancellation waits for a decision nothing may be received or sent, and it says why', () => {
  for (const info of [request(), request({ status: 'awaiting_balance', outstanding: 80 })]) {
    const seen = customPayment(info, EVERY, 'partial', { actionSlot: SLOT_NODE, held: true });
    assert.equal(portalOf(seen.tree), undefined);
    assert.equal(seen.allButtons.length, 0);
    assert.match(seen.words, /หยุดรอผลยกเลิก/);
  }
});

/**
 * The payment block with state, refs and effects kept between draws, so a save can be followed to what the page
 * shows next and where focus is sent (TASK-0383 review F4). `answer` is what the API returns to the POST.
 */
function livePayment(info, answer, props = {}, api = {}) {
  const slots = [];
  const refs = [];
  let at = 0;
  let refAt = 0;
  let effects = [];
  const posts = [];
  const load = sourceLoader(
    {
      react: {
        useEffect: (effect) => effects.push(effect),
        useRef(value) {
          const slot = refAt++;
          if (!(slot in refs)) refs[slot] = { current: value };
          return refs[slot];
        },
        useState(initial) {
          const slot = at++;
          if (!(slot in slots)) slots[slot] = slot === 0 ? info : typeof initial === 'function' ? initial() : initial;
          return [
            slots[slot],
            (next) => {
              slots[slot] = typeof next === 'function' ? next(slots[slot]) : next;
            },
          ];
        },
      },
      'react/jsx-runtime': jsxRuntime,
      'next/link': 'a',
      '@/lib/axios': {
        get: api.get ?? (() => new Promise(() => {})),
        post: async (url) => {
          posts.push(url);
          if (api.post) return api.post(url);
          return { data: answer };
        },
      },
      '@/hooks/usePendingWork': { refreshPendingWork: () => {} },
      '@/hooks/usePermissions': { usePermissions: () => ({ can: (menu, action) => EVERY.includes(`${menu}:${action}`) }) },
      '@/components/CustomSelect': 'select',
      'react-dom': { createPortal: (node, target) => ({ type: 'portal', props: { children: node, target } }) },
    },
    // The host's Error, so an error the test throws is one the source recognises.
    { crypto: globalThis.crypto, Error },
  );
  const Component = load('src/app/admin/sale-orders/components/custom-payment.tsx').default;
  const draw = () => {
    at = 0;
    refAt = 0;
    effects = [];
    return Component({ orderId: 'so-1', status: 'partial', actionSlot: SLOT_NODE, ...props });
  };
  const runEffects = () => effects.forEach((effect) => effect());
  return { draw, runEffects, posts };
}
const settled = () => new Promise((resolve) => setImmediate(resolve));
/** An element in a phone's folded card: focusing it is only seen once the fold is opened. */
function foldedTarget() {
  const fold = { open: false };
  const seen = { fold, focused: false, openWhenFocused: null };
  seen.element = {
    closest: (selector) => (selector === 'details' ? fold : null),
    focus() {
      seen.focused = true;
      seen.openWhenFocused = fold.open;
    },
  };
  return seen;
}
const statusLine = (tree, pattern) =>
  elements(tree).find((node) => node.type === 'p' && node.props.role === 'status' && pattern.test(text(node)));

// TASK-0372 R7: a page left open while the deposit was recorded from another
// tab. The API answers 409 "รับมัดจำแล้ว"; the block keeps that message, loads
// the request again (deposit received) and has the page reload the sale order,
// its receipts and history - no second receipt is asked for.
test('TASK-0372 R7: a deposit refused with 409 keeps the message and loads what is true now', async () => {
  const waiting = request({ status: 'awaiting_deposit', depositPaid: false, outstanding: 300, depositRequired: 60 });
  const now = request({ status: 'awaiting_line_files', depositPaid: true, outstanding: 240, depositRequired: 60 });
  let gets = 0;
  let changed = 0;
  const ui = livePayment(
    waiting,
    null,
    { onSuccess: () => changed++ },
    {
      get: async () => {
        gets++;
        return { data: now };
      },
      post: async () => {
        throw Object.assign(new Error('รับมัดจำแล้ว'), {
          isAxiosError: true,
          response: { status: 409, data: { message: 'รับมัดจำแล้ว' } },
        });
      },
    },
  );
  let tree = ui.draw();
  assert.match(text(tree), /รอมัดจำ/);
  const form = elements(portalOf(tree)).find((node) => node.type === 'form');
  form.props.onSubmit({ preventDefault() {} });
  await settled();
  assert.equal(changed, 1, 'the page reloads the sale order, receipts and history');
  ui.draw();
  ui.runEffects();
  await settled();
  tree = ui.draw();
  assert.equal(gets, 1, 'the request is loaded again');
  assert.equal(ui.posts.length, 1, 'nothing is sent again');
  const words = text(tree) + text(portalOf(tree) ?? '');
  assert.match(words, /รับมัดจำแล้ว/);
  assert.match(words, /รับแล้ว/);
  assert.doesNotMatch(words, /รอมัดจำ/);
  assert.doesNotMatch(words, /บันทึกรับมัดจำ 20%/);
});

test('review F4: a deposit saved from the top card says so where it is still seen, opens its fold and takes focus there', async () => {
  const ui = livePayment(
    request({ status: 'awaiting_deposit', depositPaid: false, outstanding: 300, depositRequired: 60 }),
    request({ status: 'awaiting_line_files', depositPaid: true, outstanding: 240, depositRequired: 60 }),
  );
  let tree = ui.draw();
  const form = elements(portalOf(tree)).find((node) => node.type === 'form');
  form.props.onSubmit({ preventDefault() {} });
  await settled();
  assert.deepEqual(ui.posts, ['/sale-order/so-1/custom-payments']);
  tree = ui.draw();
  // Nothing is left to do now, so the top card is gone; the message stays with the figures.
  assert.equal(portalOf(tree), undefined);
  const line = statusLine(tree, /บันทึกรับชำระแล้ว/);
  assert.ok(line);
  assert.equal(line.props.tabIndex, -1);
  const target = foldedTarget();
  line.props.ref.current = target.element;
  ui.runEffects();
  assert.deepEqual([target.focused, target.openWhenFocused], [true, true]);
  // Focus is moved once, not on every later draw.
  target.focused = false;
  ui.draw();
  ui.runEffects();
  assert.equal(target.focused, false);
});

test('review F4: a balance that leaves the order ready to send says so inside the top card that stays', async () => {
  const ui = livePayment(request({ status: 'awaiting_balance', outstanding: 80 }), request({ status: 'awaiting_balance', outstanding: 0 }));
  let tree = ui.draw();
  elements(portalOf(tree)).find((node) => node.type === 'form').props.onSubmit({ preventDefault() {} });
  await settled();
  tree = ui.draw();
  const card = portalOf(tree);
  assert.ok(statusLine(card, /บันทึกรับชำระแล้ว/));
  assert.deepEqual(buttons(card).map(text), [SEND]);
  assert.equal(statusLine(tree.props.children[0], /บันทึกรับชำระแล้ว/), undefined);
});

test('review F4: after sending, focus goes to the "sent" line with its fold opened', async () => {
  const ui = livePayment(request(), { storeOrderId: 'store-1' });
  let tree = ui.draw();
  buttons(portalOf(tree)).find((node) => text(node) === SEND).props.onClick();
  await settled();
  assert.deepEqual(ui.posts, ['/fulfillment/custom/so-1/ready']);
  tree = ui.draw();
  assert.equal(portalOf(tree), undefined);
  const line = statusLine(tree, new RegExp(`^${SENT}$`));
  assert.equal(line.props.tabIndex, -1);
  const target = foldedTarget();
  line.props.ref.current = target.element;
  ui.runEffects();
  assert.deepEqual([target.focused, target.openWhenFocused], [true, true]);
});

// --- The parcel page: quantities of a new parcel -----------------------------

const OVER = 'จำนวนที่ส่งเกินยอดคงเหลือ';

function parcelDialog(remainingUnshipped = 2) {
  const hooks = stateful();
  const created = [];
  const focused = [];
  let succeeded = 0;
  const load = sourceLoader(
    {
      react: hooks.react,
      'react/jsx-runtime': jsxRuntime,
      '@/components/Modal': 'modal',
      '@/models/store-fulfillment': class {
        createParcel(storeOrderId, body) {
          created.push({ storeOrderId, body });
          return Promise.resolve({ parcelId: 'parcel-1' });
        }
      },
      '@/lib/api-error': { getApiErrorMessage: (error) => String(error) },
      './sf-icon': 'icon',
    },
    {
      document: {
        getElementById: (id) => ({ focus: () => focused.push(id) }),
      },
    },
  );
  const Component = load(
    'src/app/admin/store-fulfillment/components/create-parcel-modal.tsx',
  ).default;
  const props = {
    isOpen: true,
    onClose: () => {},
    onSuccess: () => {
      succeeded += 1;
    },
    storeOrderId: 'order-1',
    lines: [
      {
        saleOrderListId: 'line-1',
        productName: 'แก้วสั่งผลิต',
        purchasedQty: 3,
        shippedQty: 3 - remainingUnshipped,
        remainingUnshipped,
      },
    ],
    defaultAddress: null,
  };
  const draw = () => {
    hooks.begin();
    return Component(props);
  };
  const quantity = () =>
    elements(draw()).find(
      (node) => node.type === 'input' && node.props.type === 'number',
    );
  const alerts = () =>
    elements(draw()).filter((node) => node.props?.role === 'alert');
  const button = (label) =>
    buttons(draw()).find(
      (node) => node.props['aria-label'] === label || text(node) === label,
    );
  return {
    created,
    focused,
    succeeded: () => succeeded,
    quantity,
    alerts,
    button,
    type(value) {
      quantity().props.onChange({ target: { value } });
    },
    leave() {
      quantity().props.onBlur();
    },
    fillCarrier() {
      const [carrier, tracking] = elements(draw()).filter(
        (node) => node.type === 'input' && node.props.maxLength === 120,
      );
      carrier.props.onChange({ target: { value: 'Flash Express' } });
      tracking.props.onChange({ target: { value: 'TH0123456789EF' } });
    },
    async save() {
      button('บันทึกพัสดุ').props.onClick();
      await new Promise((resolve) => setImmediate(resolve));
    },
  };
}

test('a quantity above what is left stays as typed and is flagged once the field is left', () => {
  const dialog = parcelDialog(2);
  dialog.type('5');
  // Kept, not lowered to 2; and not judged while it is still being typed.
  assert.equal(dialog.quantity().props.value, 5);
  assert.equal(dialog.quantity().props['aria-invalid'], undefined);
  assert.equal(dialog.alerts().length, 0);

  dialog.leave();
  const field = dialog.quantity();
  assert.equal(field.props.value, 5);
  assert.equal(field.props['aria-invalid'], true);
  const [alert] = dialog.alerts();
  assert.equal(text(alert), OVER);
  assert.equal(field.props['aria-describedby'], alert.props.id);
});

test('a quantity above what is left blocks the save and sends nothing', async () => {
  const dialog = parcelDialog(2);
  dialog.fillCarrier();
  dialog.type('3');
  // Saved without leaving the field first: the save itself is what flags it.
  await dialog.save();
  assert.deepEqual(dialog.created, []);
  assert.equal(dialog.succeeded(), 0);
  assert.deepEqual(dialog.focused, [dialog.quantity().props.id]);
  assert.deepEqual(dialog.alerts().map(text), [OVER]);
  assert.equal(dialog.quantity().props.value, 3);

  // Corrected, the same dialog saves what was typed.
  dialog.type('2');
  assert.equal(dialog.alerts().length, 0);
  await dialog.save();
  assert.deepEqual(plain(dialog.created), [
    {
      storeOrderId: 'order-1',
      body: {
        carrier_name: 'Flash Express',
        tracking_number: 'TH0123456789EF',
        items: [{ sale_order_list_id: 'line-1', quantity: 2 }],
      },
    },
  ]);
  assert.equal(dialog.succeeded(), 1);
});

test('a negative, fractional, empty or non-numeric quantity is read as before', () => {
  const dialog = parcelDialog(2);
  for (const [typed, kept] of [
    ['-3', 0],
    ['1.7', 1],
    ['', 0],
    ['abc', 0],
    ['2', 2],
  ]) {
    dialog.type(typed);
    assert.equal(dialog.quantity().props.value, kept, `typed "${typed}"`);
    assert.equal(dialog.alerts().length, 0, `typed "${typed}"`);
  }
});

test('the minus and plus buttons stay within what can be shipped', () => {
  const dialog = parcelDialog(2);
  assert.equal(dialog.button('ลดจำนวน').props.disabled, true);
  dialog.button('เพิ่มจำนวน').props.onClick();
  dialog.button('เพิ่มจำนวน').props.onClick();
  assert.equal(dialog.quantity().props.value, 2);
  assert.equal(dialog.button('เพิ่มจำนวน').props.disabled, true);
  dialog.button('ลดจำนวน').props.onClick();
  assert.equal(dialog.quantity().props.value, 1);
});

test('one step down from a typed quantity that is too high lands on the limit', () => {
  const dialog = parcelDialog(2);
  dialog.type('9');
  assert.equal(dialog.button('เพิ่มจำนวน').props.disabled, true);
  dialog.button('ลดจำนวน').props.onClick();
  assert.equal(dialog.quantity().props.value, 2);
});

// --- The parcel page: what recording a returned parcel says ------------------

function parcelCard(parcel, props) {
  const hooks = stateful();
  const load = sourceLoader({
    react: hooks.react,
    'react/jsx-runtime': jsxRuntime,
    '@/components/Modal': 'modal',
    '@/components/StatusBadge': 'badge',
    '@/components/CustomSelect': 'select',
    '@/models/store-fulfillment': class {},
    '@/lib/api-error': { getApiErrorMessage: (error) => String(error) },
    './sf-icon': 'icon',
  });
  const Component = load(
    'src/app/admin/store-fulfillment/components/parcel-card.tsx',
  ).default;
  hooks.begin();
  const tree = Component({
    parcel: {
      parcelId: 'parcel-1',
      status: 'shipped',
      carrierName: 'Flash Express',
      trackingNumber: 'TH0123456789EF',
      recipientName: 'ผู้รับ',
      recipientPhone: '0811111111',
      addressLine1: '1',
      addressLine2: null,
      district: 'เขต',
      province: 'จังหวัด',
      postalCode: '10100',
      createdAt: '2026-11-26T03:00:00.000Z',
      shippedAt: '2026-11-26T04:00:00.000Z',
      returnedAt: null,
      items: [{ productName: 'แก้วสั่งผลิต', quantity: 1 }],
      ...parcel,
    },
    canEdit: true,
    ...props,
    onChanged: () => {},
  });
  return tree;
}

function returnDialogText(isCustom) {
  const tree = parcelCard({}, isCustom === undefined ? {} : { isCustom });
  const dialog = elements(tree).find(
    (node) => node.type === 'modal' && node.props.title === 'บันทึกพัสดุตีกลับ',
  );
  assert.ok(dialog, 'the returned-parcel dialog is part of a shipped parcel card');
  return text(dialog);
}

test('recording a returned parcel of a normal order still announces the 50 baht shipping charge', () => {
  for (const isCustom of [undefined, false]) {
    const words = returnDialogText(isCustom);
    assert.match(words, /ระบบจะเรียกเก็บค่าจัดส่ง\s*50 บาทก่อนส่งใหม่/);
    assert.doesNotMatch(words, /Custom/);
  }
});

test('recording a returned parcel of a Custom order says no shipping is charged again, not the 50 baht text', () => {
  const words = returnDialogText(true);
  assert.match(words, /งานสั่งผลิต \(Custom\): ระบบไม่เรียกเก็บค่าจัดส่งซ้ำ/);
  assert.match(words, /สร้างพัสดุใหม่เพื่อส่งอีกครั้งได้ทันที/);
  assert.doesNotMatch(words, /50 บาท/);
  assert.doesNotMatch(words, /เรียกเก็บค่าจัดส่ง\s*50/);
});

// --- The parcel page: what the order view itself decides for a Custom order ---

const BANNER = /งานสั่งผลิต · รับคืนถ้าชำรุดหรือไม่ตรงแบบ/;
const NOTHING_LEFT = 'ลงพัสดุครบทั้ง 3 ชิ้นแล้ว ไม่มีสินค้าคงเหลือให้บันทึก';

function orderView({ custom = null, remainingUnshipped = 0, permissions, parcel = 'shipped', status = 'paid' } = {}) {
  const allowed = permissions ?? [
    'store_fulfillment:add',
    'store_fulfillment:edit',
    'sale_orders:view',
  ];
  const load = sourceLoader({
    react: {
      useId: () => 'reason',
      useState: (value) => [value, () => {}],
      useRef: (value) => ({ current: value }),
      useEffect: () => {},
    },
    'react/jsx-runtime': jsxRuntime,
    'next/link': 'a',
    '@/components/StatusBadge': 'badge',
    // TASK-0388: the one-column view reads the screen width and lands focus after a save.
    '@/hooks/useMediaQuery': { useIsPhone: () => false },
    '../../sale-orders/lib/so-display': { revealAndFocus: () => {} },
    './sf-fold': 'sf-fold',
    '@/hooks/usePermissions': {
      usePermissions: () => ({
        can: (menu, action) => allowed.includes(`${menu}:${action}`),
      }),
    },
    '@/lib/store-order-steps': { storeOrderSteps: () => [] },
    './create-parcel-modal': 'create-parcel',
    './parcel-card': 'parcel-card',
    './pickup-card': {
      __esModule: true,
      default: 'pickup-card',
      PickupFollowUpCards: 'pickup-follow-up',
      PickupWindow: 'pickup-window',
      usePickupAction: () => ({}),
    },
    './cancellation-card': 'cancellation-card',
    './delivery-conversion-card': 'delivery-conversion-card',
    './tax-invoice-card': 'tax-invoice-card',
    './return-card': 'return-card',
    './sf-icon': 'icon',
    '../store-fulfillment.css': {},
  });
  const Component = load(
    'src/app/admin/store-fulfillment/components/store-order-fulfillment.tsx',
  ).default;
  const tree = Component({
    order: {
      storeOrderId: 'order-1',
      saleOrderCode: 'SO202611260001',
      status,
      fulfillmentMethod: 'delivery',
      customerName: 'ลูกค้า',
      customerPhone: '0811111111',
      customerType: 'member',
      createdAt: '2026-11-26T03:00:00.000Z',
      total: 100,
      custom,
      cancellation: null,
      pickup: null,
      taxInvoice: null,
      shippingCharges: [],
      defaultAddress: null,
      items: [
        {
          saleOrderListId: 'line-1',
          productName: 'แก้วสั่งผลิต',
          purchasedQty: 3,
          shippedQty: 3 - remainingUnshipped,
          remainingUnshipped,
        },
      ],
      parcels: [{ parcelId: 'parcel-1', status: parcel }],
      returns: { returnableLines: [], history: [] },
    },
    onChanged: () => {},
  });
  const all = elements(tree);
  const ofType = (type) => all.filter((node) => node.type === type);
  return {
    words: text(tree),
    all,
    badges: ofType('badge').map(text),
    links: ofType('a'),
    returnCards: ofType('return-card'),
    parcelCards: ofType('parcel-card'),
    newParcel: buttons(tree).find((node) => text(node) === 'บันทึกพัสดุใหม่'),
  };
}
const CUSTOM = { requestCode: 'CU202611260001', saleOrderId: 'so/1' };

// TASK-0459: a Custom order's cancellation is filed on its request, not on the store order.
test('a Custom order waiting for its cancellation holds the parcels and says why', () => {
  const pending = { ...CUSTOM, cancellationStatus: 'pending' };
  const empty = orderView({ custom: pending, remainingUnshipped: 3 });
  assert.match(empty.words, /ลูกค้าขอยกเลิก ยังสร้างและส่งพัสดุไม่ได้/);
  assert.match(empty.words, /พักส่ง รอผลยกเลิก/);
  const hold = empty.all.find((node) => node.props?.role === 'status');
  assert.equal(empty.newParcel.props.disabled, true, 'the button stays, disabled');
  assert.equal(empty.newParcel.props['aria-describedby'], hold.props.id);
  assert.doesNotMatch(empty.words, /ไปที่พัสดุ/);

  const prepared = orderView({ custom: pending, parcel: 'preparing' });
  assert.match(prepared.words, /ลูกค้าขอยกเลิก ต้องยกเลิกพัสดุก่อนอนุมัติ ไปที่พัสดุ/);
  const notice = prepared.all.find((node) => node.props?.role === 'status');
  assert.equal(prepared.parcelCards[0].props.heldBy, notice.props.id, 'the parcel points at the notice');

  const decided = orderView({ custom: { ...CUSTOM, cancellationStatus: null }, remainingUnshipped: 3 });
  assert.equal(decided.newParcel.props.disabled, false);
  assert.equal(decided.parcelCards[0].props.heldBy, undefined);
});

test('the notice offers cancelling only while the goods can still be stopped', () => {
  const notice = (set) => {
    const seen = orderView({ custom: { ...CUSTOM, cancellationStatus: null }, ...set });
    return text(seen.all.find((node) => node.props?.role === 'status')).trim();
  };
  assert.match(notice({ parcel: 'preparing' }), /^งานสั่งผลิต · ยกเลิกได้ถ้าร้านช้า · รับคืนถ้าชำรุดหรือไม่ตรงแบบ/);
  for (const parcel of ['shipped', 'returned']) assert.doesNotMatch(notice({ parcel }), /ยกเลิกได้/, parcel);
  assert.match(notice({ parcel: 'voided', status: 'cancelled' }), /^งานสั่งผลิต เปิดใบสั่งขาย$/);
});

test('a held parcel cannot be sent or put on hold and points at the notice; cancelling it stays open', () => {
  const card = (heldBy) => {
    const tree = parcelCard({ status: 'preparing' }, { heldBy });
    return Object.fromEntries(buttons(tree).map((node) => [text(node), node.props]));
  };
  const held = card('notice-1');
  for (const label of ['ยืนยันจัดส่งแล้ว', 'พักส่งเพื่อแก้ที่อยู่']) {
    assert.equal(held[label].disabled, true, label);
    assert.equal(held[label]['aria-describedby'], 'notice-1', label);
  }
  assert.ok(!held['ยกเลิกพัสดุนี้'].disabled);
  const free = card(undefined);
  for (const label of ['ยืนยันจัดส่งแล้ว', 'พักส่งเพื่อแก้ที่อยู่']) {
    assert.equal(free[label].disabled, false, label);
    assert.equal(free[label]['aria-describedby'], undefined, label);
  }
});

test('the payment block leads to the request after the deposit, for staff who may open it', () => {
  const link = (set, permissions = [...EVERY, 'job_orders:view']) =>
    elements(customPayment(request({ status: 'in_production', customRequestId: 'cr/1', ...set }), permissions).tree)
      .find((node) => node.type === 'a' && text(node) === 'ดูคำขอ')?.props.href;
  assert.equal(link({}), '/admin/custom-review?id=cr%2F1');
  assert.equal(link({ depositPaid: false }), undefined);
  assert.equal(link({}, EVERY), undefined);
});

test('the order view of a Custom order shows the badge, the request code and the banner, keeps the return card (TASK-0217) and tells the parcel card', () => {
  const seen = orderView({ custom: CUSTOM });
  assert.ok(seen.badges.includes('Custom'));
  assert.ok(
    seen.all.some((node) => node.type === 'p' && text(node) === 'คำขอ CU202611260001'),
    'the request code under the order code',
  );
  assert.match(seen.words, BANNER);
  assert.equal(seen.links.length, 1);
  assert.equal(text(seen.links[0]), 'เปิดใบสั่งขาย');
  assert.equal(seen.links[0].props.href, '/admin/sale-orders/so%2F1');
  // TASK-0217: the card records a Custom order coming back, so it is drawn.
  assert.equal(seen.returnCards.length, 1);
  assert.equal(seen.returnCards[0].props.storeOrderId, 'order-1');
  assert.equal(seen.parcelCards.length, 1);
  assert.equal(seen.parcelCards[0].props.isCustom, true);
});

test('without the sale order view permission the Custom banner stays and its link is absent', () => {
  const seen = orderView({
    custom: CUSTOM,
    permissions: ['store_fulfillment:add', 'store_fulfillment:edit'],
  });
  assert.match(seen.words, BANNER);
  assert.equal(seen.links.length, 0);
  assert.doesNotMatch(seen.words, /เปิดใบสั่งขาย/);
});

test('the order view of a normal order has no Custom badge or banner, keeps the return card and tells the parcel card', () => {
  const seen = orderView({ custom: null });
  assert.ok(!seen.badges.includes('Custom'));
  assert.doesNotMatch(seen.words, /Custom|คำขอ CU|เปิดใบสั่งขาย/);
  assert.equal(seen.links.length, 0);
  assert.equal(seen.returnCards.length, 1);
  assert.equal(seen.returnCards[0].props.storeOrderId, 'order-1');
  assert.equal(seen.parcelCards.length, 1);
  assert.equal(seen.parcelCards[0].props.isCustom, false);
});

test('the new parcel button says why it is disabled when nothing is left, and not when something is', () => {
  const done = orderView({ remainingUnshipped: 0 });
  assert.equal(done.newParcel.props.disabled, true);
  const reason = done.all.find(
    (node) => node.type === 'p' && text(node) === NOTHING_LEFT,
  );
  assert.ok(reason, 'the reason is on the page');
  assert.ok(reason.props.id);
  assert.equal(done.newParcel.props['aria-describedby'], reason.props.id);

  const left = orderView({ remainingUnshipped: 1 });
  assert.equal(left.newParcel.props.disabled, false);
  assert.equal(left.newParcel.props['aria-describedby'], undefined);
  assert.doesNotMatch(left.words, /ไม่มีสินค้าคงเหลือให้บันทึก/);
});
