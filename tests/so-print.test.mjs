import assert from 'node:assert/strict';
import test from 'node:test';
import sourceLoader from './load-source.mjs';

// TASK-0411 review F4: what the sale order A4 sheet puts on paper. The sheets are called as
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
const SaleOrderPrint = load('src/app/admin/sale-orders/components/so-print.tsx').default;
const plain = (value) => JSON.parse(JSON.stringify(value));

const soOrder = (patch = {}) => ({
  sale_order_code: 'SO1',
  sale_order_name: 'แก้วสกรีน',
  sale_order_status: 'success',
  sale_order_type: 'normal',
  vat_type: 'include',
  vat_rate: 7,
  sale_order_subtotal: 1070,
  sale_order_vat_amount: 70,
  sale_order_shipping_fee: 0,
  saleOrderLists: [{ sale_order_list_id: 'l1', product_name: 'แก้ว', sale_order_list_qty: 10, returned_qty: 2, sale_order_list_price: 107, sale_order_list_total: 1070 }],
  ...patch,
});
const totalsOf = (order) => {
  const closing = expand(SaleOrderPrint({ order, facts: { vatText: '' } }).props.closing);
  return { ...plain(nodesOf(closing, 'totals')[0].props), words: nodesOf(closing, 'words')[0].props.amount };
};

test('TASK-0411 A5: totals and words for VAT-included, VAT-excluded and no-VAT orders', () => {
  const row = SaleOrderPrint({ order: soOrder(), facts: { vatText: '' } }).props.rows[0].cells;
  assert.equal(row[2], '10');
  assert.equal(row[3], '2');
  assert.deepEqual(totalsOf(soOrder()), {
    items: [['ยอดก่อน VAT', '1,000.00'], ['VAT 7% (รวมในราคา)', '70.00']],
    grand: ['ยอดสุทธิ (บาท)', '1,070.00'],
    words: 1070,
  });
  assert.deepEqual(totalsOf(soOrder({ vat_type: 'exclude', sale_order_subtotal: 1070, sale_order_vat_amount: 70 })).items[1], ['VAT 7%', '70.00']);
  assert.deepEqual(totalsOf(soOrder({ vat_type: 'none', sale_order_subtotal: 1000, sale_order_vat_amount: 0 })), {
    items: [['ยอดก่อน VAT', '1,000.00'], ['VAT', 'ไม่คิด']],
    grand: ['ยอดสุทธิ (บาท)', '1,000.00'],
    words: 1000,
  });
});

test('TASK-0411 R4: ยอดสินค้า and ค่าจัดส่ง print only when shipping is charged', () => {
  assert.equal(totalsOf(soOrder()).items[0][0], 'ยอดก่อน VAT');
  const shipped = totalsOf(soOrder({ sale_order_shipping_fee: 50, sale_order_subtotal: 1120, sale_order_vat_amount: 73.27 }));
  assert.deepEqual(shipped.items.slice(0, 2), [['ยอดสินค้า', '1,070.00'], ['ค่าจัดส่ง (รวมในราคาแล้ว)', '50.00']]);
  assert.deepEqual(shipped.grand, ['ยอดสุทธิ (บาท)', '1,120.00']);
});
