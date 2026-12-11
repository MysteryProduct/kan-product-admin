import { test } from 'node:test';
import assert from 'node:assert/strict';
import sourceLoader from './load-source.mjs';

// TASK-0385: the purchase order detail in one column, the work on top. The page is called as a function with its
// children replaced by names (the harness of purchase-receipt-detail); nothing is drawn, so layout is not what these show.

const DETAIL = process.env.PO_DETAIL_SOURCE || 'src/app/admin/purchase-orders/components/po-detail.tsx';
const display = sourceLoader()(process.env.PO_DISPLAY_SOURCE || 'src/app/admin/purchase-orders/lib/po-display.ts');

const STATUSES = ['draft', 'pending', 'active', 'partial', 'completed', 'inactive'];
const line = (qty, balance, unit = 'ชิ้น', name = 'แก้วเซรามิก') => ({
  purchase_order_list_qty: qty,
  purchase_order_list_balance_qty: balance,
  purchase_order_list_price: 10,
  purchase_order_list_total: qty * 10,
  productUnit: { product_unit_name: unit },
  material: { material_name: name },
});

test('R5/A5: four steps per status; a cancelled or unknown order has none', () => {
  const states = (status) => {
    const steps = display.orderSteps(status);
    return steps ? [...steps].map((step) => step.state) : null;
  };
  assert.deepEqual(states('draft'), ['current', 'todo', 'todo', 'todo']);
  assert.deepEqual(states('pending'), ['done', 'current', 'todo', 'todo']);
  assert.deepEqual(states('active'), ['done', 'done', 'current', 'todo']);
  // PoMain: a partly received order is still on "รับสินค้า".
  assert.deepEqual(states('partial'), ['done', 'done', 'current', 'todo']);
  assert.deepEqual(states('completed'), ['done', 'done', 'done', 'done']);
  assert.equal(states('inactive'), null);
  assert.equal(states('archived'), null);
  assert.equal(states('constructor'), null);
  assert.equal(states(undefined), null);
  assert.equal(display.orderSteps('draft')[0].label, 'สร้างใบสั่งซื้อ (ฉบับร่าง)');
  assert.deepEqual([...display.orderSteps('partial')].map((step) => step.short), ['สร้าง', 'อนุมัติ', 'รับสินค้า', 'รับครบ']);
  // Dates go under the steps that are done, and only there.
  const dated = display.orderSteps('pending', { created: 'c', approved: 'a' });
  assert.deepEqual([...dated].map((step) => step.date), ['c', undefined, undefined, undefined]);
  assert.deepEqual([...display.orderSteps('partial', { created: 'c', approved: 'a' })].map((step) => step.date), ['c', 'a', undefined, undefined]);
  assert.equal(display.stepLine(display.orderSteps('partial')), 'ขั้นที่ 3 จาก 4 · รับสินค้า');
  assert.equal(display.stepLine(display.orderSteps('draft')), 'ขั้นที่ 1 จาก 4 · สร้างใบสั่งซื้อ (ฉบับร่าง)');
  assert.equal(display.stepLine(display.orderSteps('completed')), 'ขั้นที่ 4 จาก 4 · รับครบแล้ว');
});

test('R3: progress in one unit, in lines when the units differ, and none without a balance', () => {
  const one = display.receiveProgress([line(10, 0), line(10, 4), line(20, 20)]);
  assert.deepEqual({ ...one }, { received: 16, ordered: 40, unit: 'ชิ้น', multiUnit: false, linesDone: 1, lines: 3 });
  assert.equal(display.receivePercent(one), 40);
  assert.equal(display.receiveNote(one), 'ค้างรับ 24 ชิ้น · รับครบแล้ว 1 จาก 3 รายการ');

  const mixed = display.receiveProgress([line(10, 0, 'ชิ้น'), line(5, 2, 'กิโลกรัม')]);
  assert.deepEqual({ ...mixed }, { received: 1, ordered: 2, unit: 'รายการ', multiUnit: true, linesDone: 1, lines: 2 });
  assert.equal(display.receiveNote(mixed), 'ค้างรับ 1 รายการ');

  assert.equal(display.receiveProgress([line(10, 0), line(10, null)]), null);
  assert.equal(display.receiveProgress([line(10, 0), { ...line(10, 0), purchase_order_list_balance_qty: undefined }]), null);
  assert.equal(display.receiveProgress([]), null);
  assert.equal(display.receivePercent({ received: 2, ordered: 3 }), 67);
  assert.equal(display.receivePercent({ received: 0, ordered: 0 }), 0);
  assert.equal(display.receivePercent({ received: 9, ordered: 3 }), 100);
});

test('R6/R8: each line says what came in', () => {
  assert.deepEqual({ ...display.lineReceipt(line(10, 0)) }, { text: 'ครบ', short: 'รับครบ', tone: 'success' });
  assert.deepEqual({ ...display.lineReceipt(line(1200, 400)) }, { text: '800 / 1,200', short: 'รับ 800', tone: 'warning' });
  assert.deepEqual({ ...display.lineReceipt(line(10, 10)) }, { text: '0 / 10', short: 'ยังไม่รับ', tone: 'muted' });
});

test('R12/R13/D2: the work card and its buttons follow status and permissions', () => {
  assert.deepEqual(STATUSES.map(display.orderWork), ['draft', 'pending', 'receiving', 'receiving', 'completed', null]);
  assert.equal(display.orderWork('constructor'), null);
  const may = (edit, approve, receive) => ({ edit, approve, receive });
  assert.deepEqual([...display.workButtons('draft', may(true, true, true))], ['edit', 'submit']);
  assert.deepEqual([...display.workButtons('draft', may(false, true, true))], []);
  assert.deepEqual([...display.workButtons('pending', may(true, true, false))], ['edit', 'approve']);
  assert.deepEqual([...display.workButtons('pending', may(false, true, false))], ['approve']);
  assert.deepEqual([...display.workButtons('pending', may(true, false, false))], ['edit']);
  // "รับสินค้าเข้าคลัง" only for an active or partial order and someone who may receive.
  for (const status of [...STATUSES, 'unknown']) {
    for (const receive of [true, false]) {
      const has = display.workButtons(status, may(true, true, receive)).includes('receive');
      assert.equal(has, receive && (status === 'active' || status === 'partial'), `${status} / ${receive}`);
    }
  }
  assert.deepEqual([...display.workButtons('completed', may(true, true, true))], []);
  assert.equal(display.receiveHref('po 1'), '/admin/purchase-receipt/new?po=po%201');
});

// ---------- the page ----------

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
const classes = (node) => (typeof node.props?.className === 'string' ? node.props.className.split(' ') : []);
const byClass = (tree, name) => nodes(tree).filter((node) => classes(node).includes(name));
const EVERY = ['purchase_orders:approve', 'purchase_orders:edit', 'purchase_orders:delete', 'purchase_orders:reject', 'purchase_orders:add', 'purchase_receipt:add'];

function orderOf(status, patch = {}) {
  const received = status === 'active' || status === 'partial' || status === 'completed';
  const balances = { active: [10, 5], partial: [0, 3], completed: [0, 0] }[status] ?? [null, null];
  return {
    purchase_order_id: 'po-1',
    purchase_order_code: 'PO1',
    purchase_order_name: 'สั่งแก้วรอบธันวาคม',
    purchase_order_status: status,
    purchase_date: '2026-12-01',
    vat_type: 'none',
    purchase_order_total: 150,
    purchase_order_detail: '',
    supplier: { supplier_name: 'ร้านวัตถุดิบ' },
    purchaseOrderLists: [
      { purchase_order_list_id: 'l1', ...line(10, received ? balances[0] : null) },
      { purchase_order_list_id: 'l2', ...line(5, received ? balances[1] : null, 'ชิ้น', 'ฝาไม้ไผ่') },
    ],
    ...patch,
  };
}

function detailPage({ status = 'partial', permissions = EVERY, phone = false, fail = false, rate = 7, patch = {} } = {}) {
  const slots = {};
  const refs = {};
  let at = 0;
  let refAt = 0;
  let effects = [];
  const toasts = [];
  const changes = [];
  const page = sourceLoader(
    {
      react: {
        useCallback: (fn) => fn,
        useEffect: (fn) => effects.push(fn),
        useRef(initial) {
          const slot = refAt++;
          if (!(slot in refs)) refs[slot] = { current: initial };
          return refs[slot];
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
      'react/jsx-runtime': { jsx: jsxNode, jsxs: jsxNode, Fragment: 'fragment' },
      'next/link': 'a',
      'next/navigation': { useRouter: () => ({ push() {}, replace() {} }) },
      'js-cookie': { get: (name) => (name === 'user' ? JSON.stringify({ employee_id: 'e1' }) : undefined) },
      '@/lib/axios': { post: async () => ({}) },
      '@/models/purchase-order': class {
        async approvePurchaseOrder() {
          if (fail) throw new Error('409');
        }
        async submitPurchaseOrder() {
          if (fail) throw new Error('409');
        }
        async deletePurchaseOrder() {}
      },
      '@/hooks/usePermissions': { usePermissions: () => ({ can: (menu, action = 'view') => permissions.includes(`${menu}:${action}`) }) },
      '@/hooks/useMediaQuery': { useIsPhone: () => phone },
      '@/hooks/useVatRate': () => rate,
      '@/lib/page-crumb': { usePageCrumb() {} },
      '@/lib/date-format': { formatThaiDate: (value) => `วันที่ ${value}` },
      '@/lib/api-error': { getApiErrorMessage: () => 'ขัดข้อง' },
      '@/components/CancellationDialog': 'cancel',
      '@/components/ConfirmDialog': 'confirm',
      '@/components/RowMenu': 'menu',
      '@/components/StatusBadge': 'badge',
      '@/components/Toast': { useToast: () => (toast) => toasts.push(toast) },
      '@/components/document-history/DocumentHistoryPanel': 'history',
      '@/components/document-history/history-entry': { actionStyle: (action) => ({ label: action }) },
    },
    {
      window: { addEventListener() {}, removeEventListener() {}, print() {} },
      document: { documentElement: { classList: { contains: () => false, add() {}, remove() {} } } },
    },
  )(DETAIL).default;
  let order = orderOf(status, patch);
  // `attach` stands in for React setting refs on the drawn elements before effects run.
  const draw = (attach) => {
    at = 0;
    refAt = 0;
    effects = [];
    const tree = page({ purchaseOrder: order, onChanged: () => changes.push('reload') });
    attach?.(tree);
    for (const effect of effects) effect();
    return tree;
  };
  const setStatus = (next) => {
    order = orderOf(next, patch);
  };
  return { draw, setStatus, toasts, changes };
}
const only = (tree, type) => nodesOf(tree, type)[0];
const workCard = (tree) => byClass(tree, 'ka-po-d-now')[0];
const buttonsOf = (tree) => {
  const go = byClass(tree, 'ka-po-d-now__go')[0];
  return go ? [...go.props.children].map((child) => words(child).trim()) : [];
};
const fakeEl = (log, name) => ({ focus: () => log.push(name), closest: () => null });
const cardOrder = (tree) =>
  nodes(tree)
    .filter((node) => classes(node).includes('ka-card') || classes(node).includes('ka-po-cancelled'))
    .map((node) => classes(node).find((name) => /^ka-po-d-(head|now|items|fold)$|^ka-po-cancelled$/.test(name)));

test('R1/R2: one column with no aside, no document-info or total card, and the facts in the header', () => {
  const tree = detailPage().draw();
  assert.equal(byClass(tree, 'ka-po-aside').length, 0);
  assert.equal(byClass(tree, 'ka-po-grid').length, 0);
  assert.ok(!nodes(tree).some((node) => /^h[23]$/.test(node.type) && /ข้อมูลเอกสาร/.test(words(node))));
  assert.equal(byClass(tree, 'ka-po-big').length, 0);
  const facts = byClass(tree, 'ka-po-d-facts')[0];
  assert.deepEqual(nodesOf(facts, 'dt').map(words), ['ผู้จำหน่าย', 'วันที่สั่ง', 'รูปแบบ VAT', 'ยอดรวมทั้งสิ้น', 'รายละเอียด']);
  assert.deepEqual(nodesOf(facts, 'dd').map(words), ['ร้านวัตถุดิบ', 'วันที่ 2026-12-01', 'ไม่คิด VAT', '฿150.00', '-']);
  assert.deepEqual(cardOrder(tree), ['ka-po-d-head', 'ka-po-d-now', 'ka-po-d-items', 'ka-po-d-fold']);
  assert.equal(words(only(tree, 'h1')), 'สั่งแก้วรอบธันวาคม');
});

test('R3/D2: a partial order shows what came in and "รับสินค้าเข้าคลัง" to the receive form', () => {
  const card = workCard(detailPage().draw());
  assert.equal(words(only(card, 'h2')), 'รับสินค้าแล้ว');
  assert.equal(words(byClass(card, 'ka-po-d-now__v')[0]), '12 / 15 ชิ้น');
  const bar = nodes(card).find((node) => node.props?.role === 'progressbar');
  assert.equal(bar.props['aria-valuemin'], 0);
  assert.equal(bar.props['aria-valuemax'], 100);
  assert.equal(bar.props['aria-valuenow'], 80);
  assert.equal(bar.props['aria-valuetext'], '12 จาก 15 ชิ้น');
  assert.match(words(card), /ค้างรับ 3 ชิ้น · รับครบแล้ว 1 จาก 2 รายการ/);
  assert.deepEqual(buttonsOf(detailPage().draw()), ['รับสินค้าเข้าคลัง']);
  const receive = nodesOf(card, 'a').find((node) => words(node).includes('รับสินค้าเข้าคลัง'));
  assert.equal(receive.props.href, '/admin/purchase-receipt/new?po=po-1');

  // An approved order with nothing in yet reads 0 / y and has the same button.
  const active = workCard(detailPage({ status: 'active' }).draw());
  assert.equal(words(byClass(active, 'ka-po-d-now__v')[0]), '0 / 15 ชิ้น');
  assert.ok(words(active).includes('รับสินค้าเข้าคลัง'));

  // Without purchase_receipt add: the card and steps stay, the button row is not drawn at all (R13).
  const noAdd = detailPage({ permissions: EVERY.filter((name) => name !== 'purchase_receipt:add') }).draw();
  assert.ok(workCard(noAdd));
  assert.equal(byClass(noAdd, 'ka-po-d-now__go').length, 0);
  assert.equal(byClass(noAdd, 'ka-po-d-steps').length, 1);
});

test('R3: different units count lines; a missing balance hides the figures but keeps steps and button', () => {
  const lists = [
    { purchase_order_list_id: 'a', ...line(10, 0, 'ชิ้น') },
    { purchase_order_list_id: 'b', ...line(4, 4, 'กิโลกรัม') },
  ];
  const mixed = workCard(detailPage({ patch: { purchaseOrderLists: lists } }).draw());
  assert.equal(words(byClass(mixed, 'ka-po-d-now__v')[0]), '1 / 2 รายการ');
  assert.match(words(mixed), /ค้างรับ 1 รายการ/);

  const missing = detailPage({ patch: { purchaseOrderLists: [{ ...line(10, null) }] } }).draw();
  const card = workCard(missing);
  assert.equal(byClass(card, 'ka-po-d-now__v').length, 0);
  assert.equal(nodes(card).filter((node) => node.props?.role === 'progressbar').length, 0);
  assert.doesNotMatch(words(card), /ค้างรับ/);
  assert.equal(byClass(card, 'ka-po-d-steps').length, 1);
  assert.deepEqual(buttonsOf(missing), ['รับสินค้าเข้าคลัง']);
  // R6: no "รับแล้ว" column without every balance.
  assert.ok(!nodesOf(missing, 'th').some((node) => words(node) === 'รับแล้ว'));
});

test('R4: a pending order shows its total and offers edit and approve by permission', () => {
  const tree = detailPage({ status: 'pending' }).draw();
  const card = workCard(tree);
  assert.equal(words(only(card, 'h2')), 'รออนุมัติ · ยอดรวมทั้งสิ้น');
  assert.equal(words(byClass(card, 'ka-po-d-now__v')[0]), '฿150.00');
  assert.match(words(card), /หลังอนุมัติจะแก้ไขใบนี้ไม่ได้ และเปิดใบรับสินค้าได้/);
  assert.deepEqual(buttonsOf(tree), ['แก้ไข', 'อนุมัติ']);
  assert.equal(nodesOf(card, 'a')[0].props.href, '/admin/purchase-orders/po-1/edit');
  assert.deepEqual(buttonsOf(detailPage({ status: 'pending', phone: true }).draw()), ['อนุมัติ', 'แก้ไข']);
  assert.deepEqual(buttonsOf(detailPage({ status: 'pending', permissions: ['purchase_orders:approve'] }).draw()), ['อนุมัติ']);
  assert.deepEqual(buttonsOf(detailPage({ status: 'pending', permissions: ['purchase_orders:edit'] }).draw()), ['แก้ไข']);
  // Nobody here may act: the card and steps stay, no row of buttons (R13).
  const none = detailPage({ status: 'pending', permissions: [] }).draw();
  assert.ok(workCard(none));
  assert.equal(byClass(none, 'ka-po-d-now__go').length, 0);
  // Approving opens the confirm dialog first.
  const ui = detailPage({ status: 'pending' });
  const approve = nodesOf(workCard(ui.draw()), 'button')[0];
  approve.props.onClick();
  assert.equal(only(ui.draw(), 'confirm').props.isOpen, true);
  assert.deepEqual(ui.changes, []);
});

test('R13: draft offers edit and submit; completed is a summary; inactive has no card or steps', () => {
  const draft = detailPage({ status: 'draft' }).draw();
  assert.equal(words(only(workCard(draft), 'h2')), 'ฉบับร่าง · ยอดรวมทั้งสิ้น');
  assert.match(words(workCard(draft)), /ยังไม่ส่งอนุมัติ ส่งแล้วผู้มีสิทธิ์จึงอนุมัติได้/);
  assert.deepEqual(buttonsOf(draft), ['แก้ไข', 'ส่งอนุมัติ']);
  assert.equal(byClass(detailPage({ status: 'draft', permissions: ['purchase_orders:approve'] }).draw(), 'ka-po-d-now__go').length, 0);

  const completed = detailPage({ status: 'completed' }).draw();
  const card = workCard(completed);
  assert.equal(words(only(card, 'h2')), 'รับสินค้าครบแล้ว');
  assert.equal(words(byClass(card, 'ka-po-d-now__v')[0]), '15 / 15 ชิ้น');
  assert.equal(nodes(card).find((node) => node.props?.role === 'progressbar').props['aria-valuenow'], 100);
  assert.equal(byClass(completed, 'ka-po-d-now__go').length, 0);
  assert.ok(!words(completed).includes('รับสินค้าเข้าคลัง'));
  // A2: print and reorder in the header of a finished order.
  assert.deepEqual(nodesOf(byClass(completed, 'ka-po-d-dh__acts')[0], 'button').map((node) => words(node).trim()), ['พิมพ์ / PDF']);
  assert.match(words(byClass(completed, 'ka-po-d-dh__acts')[0]), /สั่งซ้ำ/);

  const inactive = detailPage({ status: 'inactive' }).draw();
  assert.equal(workCard(inactive), undefined);
  assert.equal(byClass(inactive, 'ka-po-d-steps').length, 0);
  assert.deepEqual(cardOrder(inactive), ['ka-po-d-head', 'ka-po-cancelled', 'ka-po-d-items', 'ka-po-d-fold']);
  assert.equal(workCard(detailPage({ status: 'archived' }).draw()), undefined);
});

test('A5: one step is current, and each step says its state to a screen reader', () => {
  for (const status of ['draft', 'pending', 'active', 'partial']) {
    const steps = nodesOf(byClass(detailPage({ status }).draw(), 'ka-po-d-steps')[0], 'li');
    assert.equal(steps.filter((step) => step.props['aria-current'] === 'step').length, 1, status);
  }
  const steps = nodesOf(byClass(detailPage().draw(), 'ka-po-d-steps')[0], 'li');
  assert.deepEqual(
    steps.map((step) => words(byClass(step, 'sr-only')[0]).trim()),
    ['(เสร็จแล้ว)', '(เสร็จแล้ว)', '(ขั้นปัจจุบัน)', '(ยังไม่ถึง)'],
  );
  const done = nodesOf(byClass(detailPage({ status: 'completed' }).draw(), 'ka-po-d-steps')[0], 'li');
  assert.equal(done.filter((step) => step.props['aria-current']).length, 0);
  assert.equal(words(byClass(detailPage().draw(), 'ka-po-d-now__at')[0]), 'ขั้นที่ 3 จาก 4 · รับสินค้า');
});

test('R6: the received column and the phone line; the unit is also in the quantity cell', () => {
  const tree = detailPage().draw();
  const cells = byClass(tree, 'ka-po-d-it__recv').filter((node) => node.type === 'td');
  assert.deepEqual(cells.map(words), ['ครบ', '2 / 5']);
  assert.ok(classes(cells[0]).includes('ka-po-d-got--success'));
  assert.ok(classes(cells[1]).includes('ka-po-d-got--warning'));
  const active = byClass(detailPage({ status: 'active' }).draw(), 'ka-po-d-it__recv').filter((node) => node.type === 'td');
  assert.deepEqual(active.map(words), ['0 / 10', '0 / 5']);
  assert.ok(classes(active[0]).includes('ka-po-d-got--muted'));
  const qty = byClass(tree, 'ka-po-it__qty').map(words);
  assert.deepEqual(qty, ['10 ชิ้น × ฿10.00 · รับครบ', '5 ชิ้น × ฿10.00 · รับ 2']);
  // A pending order has no received column and no "รับ" on the phone line.
  const pending = detailPage({ status: 'pending' }).draw();
  assert.equal(byClass(pending, 'ka-po-d-it__recv').length, 0);
  assert.deepEqual(byClass(pending, 'ka-po-it__qty').map(words), ['10 ชิ้น × ฿10.00', '5 ชิ้น × ฿10.00']);
  // No lines: the empty message instead of an empty table.
  const empty = detailPage({ patch: { purchaseOrderLists: [] } }).draw();
  assert.match(words(byClass(empty, 'ka-po-d-items')[0]), /ไม่มีรายการวัตถุดิบ/);
  assert.equal(nodesOf(empty, 'table').length, 0);
});

test('R7: one history panel of three entries, open on a wide screen and folded on a phone', () => {
  for (const phone of [false, true]) {
    const tree = detailPage({ phone }).draw();
    assert.equal(nodesOf(tree, 'history').length, 1);
    assert.equal(only(tree, 'history').props.limit, 3);
    assert.equal(only(tree, 'history').props.endpoint, '/purchase-order/po-1/history');
    assert.equal(only(tree, 'details').props.open, !phone);
  }
  // The approval date and the cancel reason come from what the panel hands over, beyond the three it shows.
  const ui = detailPage();
  only(ui.draw(), 'history').props.onEntries([
    { action: 'received', created_at: '2026-12-04' },
    { action: 'received', created_at: '2026-12-03' },
    { action: 'received', created_at: '2026-12-02' },
    { action: 'approved', created_at: '2026-12-01' },
  ]);
  const tree = ui.draw();
  const approveStep = nodesOf(byClass(tree, 'ka-po-d-steps')[0], 'li')[1];
  assert.match(words(approveStep), /วันที่ 2026-12-01/);
  assert.match(words(only(tree, 'summary')), /^ประวัติเอกสาร · ล่าสุด: received/);

  const cancelled = detailPage({ status: 'inactive' });
  only(cancelled.draw(), 'history').props.onEntries([
    { action: 'viewed', created_at: '3' },
    { action: 'viewed', created_at: '2' },
    { action: 'viewed', created_at: '1' },
    { action: 'rejected', created_at: '2026-12-02', reason: 'ผู้จำหน่ายไม่มีของ', actor_name: 'สมชาย' },
  ]);
  assert.match(words(byClass(cancelled.draw(), 'ka-po-cancelled')[0]), /เหตุผล: ผู้จำหน่ายไม่มีของ.*สมชาย · วันที่ 2026-12-02/);
});

test('R2: the ⋯ menu keeps its items and permissions', () => {
  const labels = (options) => {
    const menu = nodesOf(detailPage(options).draw(), 'menu')[0];
    return menu ? [...menu.props.items].map((item) => item.label) : null;
  };
  assert.deepEqual(labels({ status: 'pending' }), ['ยกเลิกใบสั่งซื้อ', 'ลบ']);
  assert.deepEqual(labels({ status: 'active' }), ['ยกเลิกใบสั่งซื้อ', 'ลบ']);
  assert.equal(labels({ status: 'partial' }), null);
  assert.deepEqual(labels({ status: 'draft' }), ['ลบ']);
  assert.equal(labels({ status: 'active', permissions: ['purchase_receipt:add'] }), null);
});

test('R9: after approving, focus lands on the new work heading; a failed approval keeps it on the button', async () => {
  const log = [];
  const ui = detailPage({ status: 'pending' });
  let tree = ui.draw();
  only(workCard(tree), 'h2').props.ref.current = fakeEl(log, 'heading');
  nodesOf(workCard(tree), 'button')[0].props.ref.current = fakeEl(log, 'approve');
  only(tree, 'confirm').props.onConfirm();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(ui.changes, ['reload']);
  ui.draw(); // still pending until the reload lands: no focus yet
  assert.deepEqual(log, []);
  ui.setStatus('active');
  ui.draw();
  assert.deepEqual(log, ['heading']);
  assert.ok(words(workCard(ui.draw())).includes('รับสินค้าเข้าคลัง'));

  const failed = detailPage({ status: 'pending', fail: true });
  const failLog = [];
  tree = failed.draw();
  nodesOf(workCard(tree), 'button')[0].props.ref.current = fakeEl(failLog, 'approve');
  only(tree, 'confirm').props.onConfirm();
  await new Promise((resolve) => setImmediate(resolve));
  failed.draw();
  assert.deepEqual(failLog, ['approve']);
  assert.equal(failed.toasts.at(-1).tone, 'danger');
  const again = nodesOf(workCard(failed.draw()), 'button')[0];
  assert.equal(words(again).trim(), 'อนุมัติ');
  assert.ok(!again.props.disabled);
  assert.notEqual(again.props['aria-busy'], true);
});

test('R9/A14: after submitting a draft, focus lands on the pending card; a failure keeps it on the button', async () => {
  const log = [];
  const ui = detailPage({ status: 'draft' });
  let tree = ui.draw();
  only(workCard(tree), 'h2').props.ref.current = fakeEl(log, 'heading');
  const submit = nodesOf(workCard(tree), 'button')[0];
  submit.props.ref.current = fakeEl(log, 'submit');
  await submit.props.onClick();
  await new Promise((resolve) => setImmediate(resolve));
  ui.setStatus('pending');
  tree = ui.draw();
  assert.deepEqual(log, ['heading']);
  assert.equal(words(only(workCard(tree), 'h2')), 'รออนุมัติ · ยอดรวมทั้งสิ้น');

  const failLog = [];
  const failed = detailPage({ status: 'draft', fail: true });
  tree = failed.draw();
  const button = nodesOf(workCard(tree), 'button')[0];
  button.props.ref.current = fakeEl(failLog, 'submit');
  button.props.onClick();
  await new Promise((resolve) => setImmediate(resolve));
  failed.draw();
  assert.deepEqual(failLog, ['submit']);
  assert.ok(!nodesOf(workCard(failed.draw()), 'button')[0].props.disabled);
});

test('R9: after cancelling, focus lands on the cancelled note', async () => {
  const log = [];
  const ui = detailPage({ status: 'active' });
  let tree = ui.draw();
  only(tree, 'menu').props.items.find((item) => item.label === 'ยกเลิกใบสั่งซื้อ').onSelect();
  tree = ui.draw();
  await only(tree, 'cancel').props.onConfirm('ผิดใบ');
  ui.setStatus('inactive');
  ui.draw((drawn) => {
    byClass(drawn, 'ka-po-cancelled')[0].props.ref.current = fakeEl(log, 'note');
  });
  assert.deepEqual(log, ['note']);
});

// TASK-0412: printing is the A4 sheet; the button waits for its measured pages.
const sheetOf = (tree) => nodes(tree).find((node) => typeof node.props?.onReady === 'function');
test('TASK-0412 R1: the sheet gets the order, and print waits until its pages are measured', () => {
  const ui = detailPage({ status: 'completed' });
  let tree = ui.draw();
  const sheet = sheetOf(tree);
  assert.equal(sheet.props.order.purchase_order_code, 'PO1');
  assert.equal(sheet.props.vatRate, 7);
  assert.equal(sheet.props.cancelled, undefined);
  const printButton = () => nodesOf(byClass(ui.draw(), 'ka-po-d-dh__acts')[0], 'button')[0];
  assert.equal(printButton().props.disabled, true);
  sheet.props.onReady();
  tree = ui.draw();
  assert.equal(printButton().props.disabled, false);
  assert.equal(printButton().props['aria-busy'], undefined);
});

test('TASK-0424: a saved order shows and prints its own VAT rate, not the setting of today', () => {
  const tree = detailPage({ rate: 10, patch: { vat_type: 'exclude', vat_rate: '7.00', purchase_order_total: 1000 } }).draw();
  assert.match(words(tree), /VAT 7%/);
  assert.ok(!/10%/.test(words(tree)));
  assert.match(words(tree), /1,070\.00/);
  assert.equal(sheetOf(tree).props.vatRate, 7);
});

test('TASK-0412 R2: a cancelled order prints its cancelled note', () => {
  const ui = detailPage({ status: 'inactive' });
  const tree = ui.draw();
  assert.equal(sheetOf(tree).props.cancelled, '');
  // TASK-0412 review F5: the history's reason, actor and date, as the screen's cancelled note.
  only(tree, 'history').props.onEntries([{ action: 'rejected', reason: 'ผู้จำหน่ายเลิกผลิต', actor_name: 'สมชาย', created_at: '2026-10-03' }]);
  assert.equal(sheetOf(ui.draw()).props.cancelled, 'เหตุผล: ผู้จำหน่ายเลิกผลิต · สมชาย · วันที่ 2026-10-03');
});
