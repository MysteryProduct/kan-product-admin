import assert from 'node:assert/strict';
import test from 'node:test';
import sourceLoader from './load-source.mjs';

// TASK-0412: what the PO and goods-receipt A4 sheets put on paper. The sheets are called as
// functions with the shared print parts replaced by names; paging and drawing are print-paginate's and the
// print evidence's (PDFs recorded in the Tasks).

const jsxNode = (type, props, key) => ({ type, props, key });
function nodes(node, out = []) {
  if (Array.isArray(node)) {
    for (const child of node) nodes(child, out);
  } else if (node && typeof node === 'object') {
    out.push(node);
    nodes(node.props?.children, out);
  }
  return out;
}
function words(node) {
  if (node === null || node === undefined || node === false || node === true) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(words).join('');
  return words(node.props?.children);
}
/** Calls the sheet's own parts (function types) so their output can be read too. */
function expand(node) {
  if (Array.isArray(node)) return node.map(expand);
  if (!node || typeof node !== 'object') return node;
  if (typeof node.type === 'function') return expand(node.type(node.props));
  return { ...node, props: { ...node.props, children: expand(node.props?.children) } };
}
const nodesOf = (tree, type) => nodes(tree).filter((node) => node.type === type);

const load = sourceLoader({
  react: { useCallback: (fn) => fn, useEffect() {}, useState: (initial) => [initial, () => {}] },
  'react/jsx-runtime': { jsx: jsxNode, jsxs: jsxNode, Fragment: 'fragment' },
  '@/lib/date-format': { formatThaiDate: (value) => `วันที่ ${value}`, formatThaiDateTime: () => 'ตอนนี้' },
  '@/components/print/PrintDocument': {
    default: 'doc',
    PrintAmountWords: 'words',
    PrintGroupHead: 'group',
    PrintLetterhead: 'letterhead',
    PrintSignatures: 'sigs',
    PrintStamp: 'stamp',
    PrintTotals: 'totals',
  },
});
const PurchaseOrderPrint = load('src/app/admin/purchase-orders/components/po-print.tsx').default;
const { SupplierBlock } = load('src/app/admin/purchase-orders/components/po-print.tsx');
const GoodsReceiptPrint = load('src/app/admin/purchase-receipt/components/gr-print.tsx').default;
const plain = (value) => JSON.parse(JSON.stringify(value));

const supplier = {
  supplier_id: 's1',
  supplier_name: 'บริษัท แพ็คดี ซัพพลาย จำกัด',
  supplier_address: '88/1 หมู่ 4',
  tax_id: '0105556012345',
  supplier_phone: '02-123-4567',
  supplier_contact: 'คุณวิชัย',
};
const poLine = (id, qty, balance, price) => ({
  purchase_order_list_id: id,
  material: { material_name: `วัตถุดิบ ${id}` },
  productUnit: { product_unit_name: 'ชิ้น' },
  purchase_order_list_qty: qty,
  purchase_order_list_balance_qty: balance,
  purchase_order_list_price: price,
  purchase_order_list_total: qty * price,
});
const po = (patch = {}) => ({
  purchase_order_code: 'PO1',
  purchase_order_name: 'สั่งบรรจุภัณฑ์',
  purchase_order_status: 'partial',
  purchase_date: '2026-10-01',
  vat_type: 'exclude',
  purchase_order_total: 16354,
  purchase_order_detail: 'ส่งก่อน 10 ต.ค.\nเครดิต 30 วัน',
  supplier,
  purchaseOrderLists: [poLine('a', 1000, 0, 4.5), poLine('b', 200, 80, 18), poLine('c', 5, 5, 350)],
  ...patch,
});

test('TASK-0412 A4: รับแล้ว says ครบ or received / ordered, and – before approval or without balances', () => {
  const received = (order) => PurchaseOrderPrint({ order, vatRate: 7 }).props.rows.map((row) => row.cells[5]);
  assert.deepEqual(received(po()), ['ครบ', '120 / 200', '0 / 5']);
  assert.deepEqual(received(po({ purchase_order_status: 'draft' })), ['–', '–', '–']);
  const noBalance = po({ purchaseOrderLists: [poLine('a', 10, null, 1)] });
  assert.deepEqual(received(noBalance), ['–']);
});

test('TASK-0412 A2: เลขเดิม only when the order has one; facts as the screen words them', () => {
  const meta = (order) => plain(nodesOf(PurchaseOrderPrint({ order, vatRate: 7 }).props.head, 'letterhead')[0].props.meta);
  assert.deepEqual(meta(po()), [['วันที่สั่ง', 'วันที่ 2026-10-01']]);
  assert.deepEqual(meta(po({ legacy_code: 'PO-0158' })), [['วันที่สั่ง', 'วันที่ 2026-10-01'], ['เลขเดิม', 'PO-0158']]);
  const head = expand(PurchaseOrderPrint({ order: po(), vatRate: 7 }).props.head);
  const text = words(head);
  assert.match(text, /ราคาไม่รวม VAT · แยก 7%/);
  assert.match(text, /17,498\.78/);
  assert.match(text, /ส่งก่อน 10 ต\.ค\.\nเครดิต 30 วัน/);
  assert.equal(words(nodesOf(head, 'stamp')[0]), 'รับบางส่วน');
  assert.doesNotMatch(words(expand(PurchaseOrderPrint({ order: po({ purchase_order_detail: ' ' }), vatRate: 7 }).props.head)), /รายละเอียด/);
});

test('TASK-0412 A2: empty supplier fields leave no empty lines; each contact item stays whole', () => {
  const full = SupplierBlock({ supplier });
  assert.deepEqual(nodesOf(full, 'p').map(words), ['บริษัท แพ็คดี ซัพพลาย จำกัด', '88/1 หมู่ 4', 'เลขผู้เสียภาษี 0105556012345 · โทร 02-123-4567 · ติดต่อ คุณวิชัย']);
  assert.equal(nodes(full).filter((node) => node.props?.className === 'ka-print-nowrap').length, 3);
  const bare = SupplierBlock({ supplier: { supplier_name: 'ร้านเล็ก', supplier_address: '', tax_id: null, supplier_phone: ' ' } });
  assert.deepEqual(nodesOf(bare, 'p').map(words), ['ร้านเล็ก']);
});

test('TASK-0412 A3: totals equal the screen for each VAT type; words read the grand total', () => {
  const closing = (vat_type) => expand(PurchaseOrderPrint({ order: po({ vat_type }), vatRate: 7 }).props.closing);
  const exclude = closing('exclude');
  const totals = nodesOf(exclude, 'totals')[0].props;
  assert.deepEqual(plain(totals.items), [['ยอดก่อน VAT', '16,354.00'], ['VAT 7%', '1,144.78']]);
  assert.deepEqual(plain(totals.grand), ['ยอดรวมทั้งสิ้น (บาท)', '17,498.78']);
  assert.equal(nodesOf(exclude, 'words')[0].props.amount, 17498.78);
  assert.deepEqual(plain(nodesOf(exclude, 'sigs')[0].props.labels), ['ผู้สั่งซื้อ', 'ผู้อนุมัติ']);

  const include = nodesOf(closing('include'), 'totals')[0].props;
  assert.deepEqual(plain(include.items), [['ยอดก่อน VAT', '15,284.11'], ['VAT 7% (รวมในราคาแล้ว)', '1,069.89']]);
  assert.deepEqual(plain(include.grand), ['ยอดรวมทั้งสิ้น (บาท)', '16,354.00']);
  const none = nodesOf(closing('none'), 'totals')[0].props;
  assert.deepEqual(plain(none.items), [['ยอดก่อน VAT', '16,354.00'], ['VAT', 'ไม่คิด']]);
  assert.equal(nodesOf(closing('none'), 'words')[0].props.amount, 16354);
});

const receipt = (patch = {}) => ({
  purchase_receipt_code: 'GR1',
  purchase_receipt_status: 'approved',
  entry_date: '2026-10-08',
  purchaseOrder: { purchase_order_code: 'PO1' },
  purchase_receipt_detail: 'รับบางส่วน',
  vat_type: 'exclude',
  vat_rate: 7,
  purchase_receipt_total: 9180,
  supplier,
  purchaseReceiptLists: [
    { purchase_receipt_list_id: 'r1', material: { material_name: 'กล่อง' }, productUnit: { product_unit_name: 'ใบ' }, purchase_receipt_list_qty: 120, purchase_receipt_list_price: 18, purchase_receipt_list_total: 2160 },
    { purchase_receipt_list_id: 'r2', purchaseOrderList: { material: { material_name: 'ฝา' } }, purchase_receipt_list_qty: 1560, purchase_receipt_list_price: 4.5, purchase_receipt_list_total: 7020 },
  ],
  ...patch,
});
const grSheet = (patch, props = {}) => GoodsReceiptPrint({ receipt: receipt(patch), order: null, settingsRate: 7, title: 'รับจาก PO1', ...props });

test('TASK-0412 R4/R5: the goods receipt rows, reference, approval and stock effect', () => {
  const sheet = grSheet({}, { approval: 'วันที่ 2026-10-08 โดย สมหญิง' });
  assert.deepEqual(plain(sheet.props.rows.map((row) => row.cells)), [
    [1, 'กล่อง', '120', 'ใบ', '18.00', '2,160.00', '+120 ใบ เพิ่มแล้ว'],
    [2, 'ฝา', '1,560', '-', '4.50', '7,020.00', '+1,560 เพิ่มแล้ว'],
  ]);
  const head = expand(sheet.props.head);
  assert.deepEqual(plain(nodesOf(head, 'letterhead')[0].props.meta), [['วันที่รับ', 'วันที่ 2026-10-08'], ['อ้างอิงใบสั่งซื้อ', 'PO1']]);
  assert.match(words(head), /อนุมัติเมื่อวันที่ 2026-10-08 โดย สมหญิง/);
  assert.doesNotMatch(words(expand(grSheet().props.head)), /อนุมัติเมื่อ/);
  const closing = expand(sheet.props.closing);
  assert.deepEqual(plain(nodesOf(closing, 'totals')[0].props.grand), ['ยอดรวมทั้งสิ้น (บาท)', '9,822.60']);
  assert.deepEqual(plain(nodesOf(closing, 'sigs')[0].props.labels), ['ผู้รับสินค้า', 'ผู้ตรวจรับ']);

  const cancelled = grSheet({ purchase_receipt_status: 'rejected' }, { cancelled: 'เหตุผล: ของเสีย' });
  assert.deepEqual(cancelled.props.rows.map((row) => row.cells[6]), ['ไม่มีผลต่อสต็อก', 'ไม่มีผลต่อสต็อก']);
  assert.match(words(expand(cancelled.props.head)), /ใบรับสินค้านี้ถูกยกเลิก · เหตุผล: ของเสีย/);
});
