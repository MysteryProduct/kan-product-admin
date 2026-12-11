import { test } from 'node:test';
import assert from 'node:assert/strict';
import sourceLoader from './load-source.mjs';

// TASK-0386: the purchase receipt detail in one column. The page is called as a function with its children
// replaced by names (the so-detail harness of sale-order-v2); nothing is drawn, so layout is not what these show.

const DETAIL = process.env.RECEIPT_DETAIL_SOURCE || 'src/app/admin/purchase-receipt/components/receipt-detail.tsx';
const display = sourceLoader()('src/app/admin/purchase-receipt/lib/pr-display.ts');

test('R12/D5: the work card follows the status, and a pending receipt nobody here may act on has none', () => {
  const every = { approve: true, edit: true };
  assert.equal(display.receiptWork('pending', every), 'pending');
  assert.equal(display.receiptWork('pending', { approve: false, edit: true }), 'pending');
  assert.equal(display.receiptWork('pending', { approve: true, edit: false }), 'pending');
  assert.equal(display.receiptWork('pending', { approve: false, edit: false }), null);
  assert.equal(display.receiptWork('approved', { approve: false, edit: false }), 'approved');
  assert.equal(display.receiptWork('rejected', every), null);
  assert.equal(display.receiptWork('unknown', every), null);
  assert.equal(display.receiptWork(undefined, every), null);
});

test('R6: the stock effect says what happens to stock for each status', () => {
  assert.deepEqual({ ...display.stockEffect('pending', 1200, 'กิโลกรัม') }, { text: '+1,200 กิโลกรัม เมื่ออนุมัติ', short: '+สต็อกเมื่ออนุมัติ', tone: 'warning' });
  assert.deepEqual({ ...display.stockEffect('approved', 5, 'ชิ้น') }, { text: '+5 ชิ้น เพิ่มแล้ว', short: 'เพิ่มสต็อกแล้ว', tone: 'success' });
  assert.deepEqual({ ...display.stockEffect('rejected', 5, 'ชิ้น') }, { text: 'ไม่มีผลต่อสต็อก', short: 'ไม่มีผลต่อสต็อก', tone: 'muted' });
  assert.equal(display.stockEffect('approved', 3, '').text, '+3 เพิ่มแล้ว');
});

test('D2: "รับสินค้าเพิ่ม" needs an approved receipt, an order that still takes goods and the add permission', () => {
  for (const order of ['draft', 'pending', 'active', 'partial', 'completed', 'inactive', undefined]) {
    for (const receipt of ['pending', 'approved', 'rejected']) {
      for (const mayAdd of [true, false]) {
        const expected = receipt === 'approved' && mayAdd && (order === 'active' || order === 'partial');
        assert.equal(display.canReceiveMore(receipt, order, mayAdd), expected, `${receipt} / ${order} / ${mayAdd}`);
      }
    }
  }
});

test('R3/R4: the progress bar takes a rounded share, held between 0 and 100', () => {
  assert.equal(display.progressPercent({ received: 2, ordered: 3, unit: 'ชิ้น' }), 67);
  assert.equal(display.progressPercent({ received: 0, ordered: 0, unit: 'ชิ้น' }), 0);
  assert.equal(display.progressPercent({ received: 9, ordered: 3, unit: 'ชิ้น' }), 100);
});

test('R4: the approval line comes from the history, without a bare id for a name', () => {
  const entries = [
    { action: 'rejected', created_at: '2026-12-02', actor_name: 'ข' },
    { action: 'approved', created_at: '2026-12-01', actor_name: 'สมชาย' },
    { action: 'created', created_at: '2026-11-30', actor_name: 'ก' },
  ];
  assert.deepEqual({ ...display.approvalEntry(entries) }, { at: '2026-12-01', by: 'สมชาย' });
  assert.deepEqual({ ...display.approvalEntry([{ action: 'approved', created_at: 'x', actor_name: '01a1ad56-6325-765c-b85f-76fe6ba456ad' }]) }, { at: 'x', by: null });
  assert.equal(display.approvalEntry([{ action: 'created', created_at: 'x' }]), null);
  assert.equal(display.approvalEntry([]), null);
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
const byClass = (tree, name) =>
  nodes(tree).filter((node) => typeof node.props?.className === 'string' && node.props.className.split(' ').includes(name));
const EVERY = ['purchase_receipt:approve', 'purchase_receipt:edit', 'purchase_receipt:delete', 'purchase_receipt:reject', 'purchase_receipt:add'];

function receiptOf(status, patch = {}) {
  return {
    purchase_receipt_id: 'pr-1',
    purchase_receipt_code: 'PR1',
    purchase_receipt_status: status,
    purchase_order_id: 'po-1',
    purchaseOrder: { purchase_order_code: 'PO1' },
    entry_date: '2026-12-01',
    vat_type: 'none',
    vat_rate: 0,
    purchase_receipt_total: 300,
    supplier: { supplier_name: 'ร้านวัตถุดิบ' },
    purchaseReceiptLists: [
      { purchase_receipt_list_id: 'l1', purchase_receipt_list_qty: 3, purchase_receipt_list_price: 100, purchase_receipt_list_total: 300, productUnit: { product_unit_name: 'ชิ้น' }, material: { material_name: 'แก้วเซรามิก' } },
    ],
    ...patch,
  };
}
function orderOf(status) {
  return {
    purchase_order_id: 'po-1',
    purchase_order_code: 'PO1',
    purchase_order_status: status,
    purchaseOrderLists: [{ purchase_order_list_qty: 10, purchase_order_list_balance_qty: 7, productUnit: { product_unit_name: 'ชิ้น' } }],
  };
}

function detailPage({ status = 'pending', order = orderOf('partial'), permissions = EVERY, phone = false, approveFails = false, patch = {} } = {}) {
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
      'next/navigation': { useRouter: () => ({ push() {}, replace() {} }), useSearchParams: () => ({ get: () => null }) },
      'js-cookie': { get: (name) => (name === 'user' ? JSON.stringify({ employee_id: 'e1' }) : undefined) },
      '@/lib/axios': { post: async () => ({}) },
      '@/models/purchase-receipt': class {
        async approvePurchaseReceipt() {
          if (approveFails) throw new Error('409');
        }
        async deletePurchaseReceipt() {}
      },
      '@/hooks/usePermissions': { usePermissions: () => ({ can: (menu, action = 'view') => permissions.includes(`${menu}:${action}`) }) },
      '@/hooks/useMediaQuery': { useIsPhone: () => phone },
      '@/hooks/useVatRate': () => 7,
      '@/lib/page-crumb': { usePageCrumb() {} },
      '@/lib/date-format': { formatThaiDate: (value) => `วันที่ ${value}` },
      '@/lib/api-error': { getApiErrorMessage: () => 'ขัดข้อง' },
      '@/components/CancellationDialog': 'cancel',
      '@/components/ConfirmDialog': 'confirm',
      '@/components/DocumentCode': 'code',
      '@/components/RowMenu': 'menu',
      '@/components/StatusBadge': 'badge',
      '@/components/Toast': { useToast: () => (toast) => toasts.push(toast) },
      '@/components/document-history/DocumentHistoryPanel': 'history',
      '@/components/document-history/history-entry': { actionStyle: (action) => ({ label: action }) },
    },
    {
      window: { addEventListener() {}, removeEventListener() {}, setTimeout() {}, print() {} },
      document: { documentElement: { classList: { contains: () => false, add() {}, remove() {} } } },
    },
  )(DETAIL).default;
  let receipt = receiptOf(status, patch);
  // `attach` stands in for React setting refs on the drawn elements before effects run.
  const draw = (attach) => {
    at = 0;
    refAt = 0;
    effects = [];
    const tree = page({ receipt, order, onChanged: () => changes.push('reload') });
    attach?.(tree);
    for (const effect of effects) effect();
    return tree;
  };
  const setStatus = (next) => {
    receipt = receiptOf(next);
  };
  return { draw, setStatus, toasts, changes };
}
const only = (tree, type) => nodesOf(tree, type)[0];
const workCard = (tree) => byClass(tree, 'ka-pr-d-now')[0];
const buttonsOf = (tree) => {
  const go = byClass(tree, 'ka-pr-d-now__go')[0];
  return go ? [...go.props.children].map((child) => words(child).trim()) : [];
};
const fakeEl = (log, name) => ({ focus: () => log.push(name), closest: () => null });

test('R1/R2: one column with no document-info card, no aside and the facts in the header', () => {
  const tree = detailPage().draw();
  assert.equal(byClass(tree, 'ka-po-aside').length, 0);
  assert.equal(byClass(tree, 'ka-po-grid').length, 0);
  assert.ok(!nodes(tree).some((node) => node.type === 'h2' && words(node) === 'ข้อมูลเอกสาร'));
  assert.ok(!nodes(tree).some((node) => node.type === 'h2' && words(node) === 'ผลต่อสต็อก'));
  const facts = byClass(tree, 'ka-pr-d-facts')[0];
  assert.deepEqual(nodesOf(facts, 'dt').map(words), ['อ้างอิงใบสั่งซื้อ', 'วันที่รับ', 'ผู้จำหน่าย', 'รูปแบบ VAT', 'ยอดรวมทั้งสิ้น', 'หมายเหตุ']);
  assert.equal(only(facts, 'a').props.href, '/admin/purchase-orders/po-1');
  // Card order: header, work, lines, history.
  const order = nodes(tree)
    .filter((node) => typeof node.props?.className === 'string' && /\bka-card\b/.test(node.props.className))
    .map((node) => node.props.className.split(' ').find((name) => name.startsWith('ka-pr-d-')));
  assert.deepEqual(order, ['ka-pr-d-head', 'ka-pr-d-now', 'ka-pr-d-items', 'ka-pr-d-fold']);
  // payment-receipts.css also styles `.ka-pr` and stays loaded after a visit there.
  assert.ok(!tree.props.className.split(' ').includes('ka-pr'), tree.props.className);
});

test('R3: a pending receipt counts its lines, shows the order received including it, and offers edit and approve', () => {
  const tree = detailPage().draw();
  const card = workCard(tree);
  assert.equal(words(only(card, 'h2')), 'รออนุมัติ · อนุมัติแล้วสต็อกจะเพิ่ม');
  assert.match(words(card), /1 รายการ/);
  assert.match(words(card), /ใบสั่งซื้อ PO1 รับแล้ว \(รวมใบนี้\)/);
  assert.match(words(card), /3 \/ 10 ชิ้น/);
  const bar = nodes(card).find((node) => node.props?.role === 'progressbar');
  assert.equal(bar.props['aria-valuemax'], 100);
  assert.equal(bar.props['aria-valuenow'], 30);
  assert.equal(bar.props['aria-valuetext'], '3 จาก 10 ชิ้น');
  assert.deepEqual(buttonsOf(tree), ['แก้ไข', 'อนุมัติ']);
  assert.deepEqual(buttonsOf(detailPage({ phone: true }).draw()), ['อนุมัติ', 'แก้ไข']);
  assert.deepEqual(buttonsOf(detailPage({ permissions: ['purchase_receipt:approve'] }).draw()), ['อนุมัติ']);
});

test('D5: a pending receipt with neither edit nor approve has no work card at all', () => {
  const tree = detailPage({ permissions: ['purchase_receipt:view'] }).draw();
  assert.equal(workCard(tree), undefined);
  assert.equal(byClass(tree, 'ka-pr-d-items').length, 1);
});

test('R4/D2: an approved receipt of an order still open offers print, the order and "รับสินค้าเพิ่ม"', () => {
  const tree = detailPage({ status: 'approved' }).draw();
  const card = workCard(tree);
  assert.equal(words(only(card, 'h2')), 'เพิ่มเข้าสต็อกแล้ว');
  assert.match(words(card), /ใบสั่งซื้อ PO1 รับแล้ว3/);
  assert.doesNotMatch(words(card), /รวมใบนี้/);
  assert.deepEqual(buttonsOf(tree), ['พิมพ์ / PDF', 'เปิดใบสั่งซื้อ', 'รับสินค้าเพิ่มจาก PO1']);
  const more = nodesOf(card, 'a').find((node) => words(node).includes('รับสินค้าเพิ่ม'));
  assert.equal(more.props.href, '/admin/purchase-receipt/new?po=po-1');
  assert.deepEqual(buttonsOf(detailPage({ status: 'approved', phone: true }).draw()), ['รับสินค้าเพิ่มจาก PO1', 'เปิดใบสั่งซื้อ', 'พิมพ์ / PDF']);

  // No button for a finished or cancelled order, without the add permission, or without the order.
  for (const options of [{ order: orderOf('completed') }, { order: orderOf('inactive') }, { permissions: ['purchase_receipt:approve'] }, { order: null }]) {
    const other = detailPage({ status: 'approved', ...options }).draw();
    assert.ok(!words(other).includes('รับสินค้าเพิ่ม'), JSON.stringify(options));
    assert.deepEqual(buttonsOf(other).slice(0, 2), ['พิมพ์ / PDF', 'เปิดใบสั่งซื้อ']);
  }
  // R5: without the order the card keeps its own part and drops the order's.
  const missing = detailPage({ status: 'approved', order: null }).draw();
  assert.equal(byClass(missing, 'ka-pr-d-now__po').length, 0);
  assert.match(words(workCard(missing)), /เพิ่มเข้าสต็อกแล้ว/);
});

test('R5: an order without balances shows its status but no figure or bar', () => {
  const order = { ...orderOf('partial'), purchaseOrderLists: [{ purchase_order_list_qty: 10, purchase_order_list_balance_qty: null }] };
  const card = workCard(detailPage({ order }).draw());
  assert.equal(nodes(card).filter((node) => node.props?.role === 'progressbar').length, 0);
  assert.match(words(card), /สถานะใบสั่งซื้อตอนนี้/);
});

test('R4: the approval line is read from the history the panel hands over', () => {
  const ui = detailPage({ status: 'approved' });
  let tree = ui.draw();
  assert.doesNotMatch(words(workCard(tree)), /อนุมัติเมื่อ/);
  only(tree, 'history').props.onEntries([{ action: 'approved', created_at: '2026-12-01', actor_name: 'สมชาย' }]);
  tree = ui.draw();
  assert.match(words(workCard(tree)), /อนุมัติเมื่อ วันที่ 2026-12-01 โดย สมชาย/);
  // R8 (D7): the history summary reads "ประวัติเอกสาร · ล่าสุด: …".
  assert.match(words(only(tree, 'summary')), /^ประวัติเอกสาร · ล่าสุด: \S/);
});

test('R6: the stock column says what each status does', () => {
  const cell = (status) => words(byClass(detailPage({ status }).draw(), 'ka-pr-d-it__fx').find((node) => node.type === 'td'));
  assert.equal(cell('pending'), '+3 ชิ้น เมื่ออนุมัติ');
  assert.equal(cell('approved'), '+3 ชิ้น เพิ่มแล้ว');
  assert.equal(cell('rejected'), 'ไม่มีผลต่อสต็อก');
  // A6: a receipt without lines says so instead of drawing an empty table.
  const empty = detailPage({ patch: { purchaseReceiptLists: [] } }).draw();
  assert.match(words(byClass(empty, 'ka-pr-d-items')[0]), /ไม่มีรายการที่รับ/);
  assert.equal(nodesOf(empty, 'table').length, 0);
  assert.match(words(workCard(empty)), /0 รายการ/);
});

test('D3: a cancelled receipt has its note, no work card and print in the header', () => {
  const tree = detailPage({ status: 'rejected' }).draw();
  assert.equal(workCard(tree), undefined);
  assert.equal(byClass(tree, 'ka-po-cancelled').length, 1);
  // R1: header, cancelled note, lines, history.
  const cards = [...[tree.props.children].flat(Infinity)].filter((node) => node && typeof node === 'object' && typeof node.props?.className === 'string');
  assert.deepEqual(
    cards.map((node) => node.props.className.split(' ').find((name) => /^ka-pr-d-(head|items|fold)$|^ka-po-cancelled$/.test(name))).filter(Boolean),
    ['ka-pr-d-head', 'ka-po-cancelled', 'ka-pr-d-items', 'ka-pr-d-fold'],
  );
  const acts = byClass(tree, 'ka-pr-d-dh__acts')[0];
  assert.match(words(acts), /พิมพ์ \/ PDF/);
});

test('R7: one history panel of three entries, open on a wide screen and folded on a phone', () => {
  for (const phone of [false, true]) {
    const tree = detailPage({ phone }).draw();
    assert.equal(nodesOf(tree, 'history').length, 1);
    assert.equal(only(tree, 'history').props.limit, 3);
    assert.equal(only(tree, 'details').props.open, !phone);
  }
});

test('R2: the ⋯ menu keeps its items and permissions; without one it is not drawn', () => {
  const labels = (options) => {
    const menu = nodesOf(detailPage(options).draw(), 'menu')[0];
    return menu ? [...menu.props.items].map((item) => item.label) : null;
  };
  assert.deepEqual(labels({}), ['พิมพ์', 'ลบ', 'ยกเลิกเอกสาร']);
  assert.deepEqual(labels({ permissions: ['purchase_receipt:approve'] }), ['พิมพ์']);
  assert.deepEqual(labels({ status: 'approved' }), ['ยกเลิกเอกสาร']);
  assert.equal(labels({ status: 'approved', permissions: ['purchase_receipt:approve', 'purchase_receipt:add'] }), null);
});

test('R9: after approving, focus lands on the new work heading; a failed approval keeps it on the button', async () => {
  const log = [];
  const ui = detailPage();
  let tree = ui.draw();
  only(workCard(tree), 'h2').props.ref.current = fakeEl(log, 'heading');
  nodesOf(workCard(tree), 'button')[0].props.ref.current = fakeEl(log, 'approve');
  const confirm = nodesOf(tree, 'confirm')[0];
  confirm.props.onConfirm();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(ui.changes, ['reload']);
  ui.draw(); // still pending until the reload lands: no focus yet
  assert.deepEqual(log, []);
  ui.setStatus('approved');
  ui.draw();
  assert.deepEqual(log, ['heading']);

  const failed = detailPage({ approveFails: true });
  const failLog = [];
  tree = failed.draw();
  nodesOf(workCard(tree), 'button')[0].props.ref.current = fakeEl(failLog, 'approve');
  nodesOf(tree, 'confirm')[0].props.onConfirm();
  await new Promise((resolve) => setImmediate(resolve));
  failed.draw();
  assert.deepEqual(failLog, ['approve']);
  assert.equal(failed.toasts.at(-1).tone, 'danger');
  // The approve button can be pressed again.
  const again = nodesOf(workCard(failed.draw()), 'button')[0];
  assert.equal(words(again).trim(), 'อนุมัติ');
  assert.ok(!again.props.disabled);
  assert.notEqual(again.props['aria-busy'], true);
});

test('R9: after cancelling, focus lands on the cancelled note', async () => {
  const log = [];
  const ui = detailPage({ status: 'approved' });
  let tree = ui.draw();
  only(tree, 'menu').props.items.find((item) => item.label === 'ยกเลิกเอกสาร').onSelect();
  tree = ui.draw();
  await only(tree, 'cancel').props.onConfirm('ผิดใบ');
  ui.setStatus('rejected');
  ui.draw((drawn) => {
    byClass(drawn, 'ka-po-cancelled')[0].props.ref.current = fakeEl(log, 'note');
  });
  assert.deepEqual(log, ['note']);
});

// TASK-0412: printing is the A4 sheet; print waits for its measured pages.
const sheetOf = (tree) => nodes(tree).find((node) => typeof node.props?.onReady === 'function');
test('TASK-0412 R4: the approval prints only while the receipt stands approved; print waits for the sheet', () => {
  const approval = { at: '2026-10-08', by: 'สมหญิง' };
  const ui = detailPage({ status: 'approved', patch: { approval } });
  const sheet = sheetOf(ui.draw());
  assert.equal(sheet.props.approval, 'วันที่ 2026-10-08 โดย สมหญิง');
  assert.equal(sheet.props.cancelled, undefined);
  const printOf = () => nodesOf(workCard(ui.draw()), 'button').find((node) => /พิมพ์/.test(words(node)));
  assert.equal(printOf().props.disabled, true);
  sheet.props.onReady();
  assert.equal(printOf().props.disabled, false);

  const rejected = sheetOf(detailPage({ status: 'rejected', patch: { approval } }).draw());
  assert.equal(rejected.props.approval, undefined);
  assert.equal(rejected.props.cancelled, '');
  // TASK-0412 review F5: the history's reason, actor and date, as the screen's cancelled note.
  const cancelledUi = detailPage({ status: 'rejected' });
  only(cancelledUi.draw(), 'history').props.onEntries([{ action: 'rejected', reason: 'ผู้จำหน่ายเลิกผลิต', actor_name: 'สมชาย', created_at: '2026-10-03' }]);
  assert.equal(sheetOf(cancelledUi.draw()).props.cancelled, 'เหตุผล: ผู้จำหน่ายเลิกผลิต · สมชาย · วันที่ 2026-10-03');
  const pending = detailPage({ status: 'pending' }).draw();
  const menuPrint = nodesOf(pending, 'menu')[0].props.items.find((item) => item.label === 'พิมพ์');
  assert.equal(menuPrint.disabled, true);
});

test('TASK-0425: a receipt an invoice refers to offers no cancel and names the invoices; the rest still do', () => {
  const labels = (tree) => (only(tree, 'menu')?.props.items ?? []).map((item) => item.label);
  const blocked = detailPage({ status: 'approved', patch: { invoice_codes: ['IS1', 'IS2'] } }).draw();
  assert.ok(!labels(blocked).includes('ยกเลิกเอกสาร'));
  assert.match(words(blocked), /ยกเลิกเอกสารไม่ได้มีใบชำระหนี้ IS1, IS2/);
  for (const patch of [{}, { invoice_codes: [] }]) {
    const free = detailPage({ status: 'approved', patch }).draw();
    assert.ok(labels(free).includes('ยกเลิกเอกสาร'));
    assert.doesNotMatch(words(free), /ยกเลิกเอกสารไม่ได้/);
  }
  const cancelled = detailPage({ status: 'rejected', patch: { invoice_codes: ['IS1'] } }).draw();
  assert.doesNotMatch(words(cancelled), /ยกเลิกเอกสารไม่ได้/);
});
