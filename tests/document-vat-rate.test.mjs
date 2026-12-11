import { test } from 'node:test';
import assert from 'node:assert/strict';
import sourceLoader from './load-source.mjs';

// TASK-0424: documents show the VAT rate they were saved with; a form shows the rate the API will save.
const load = sourceLoader();
const { editVatRate } = load('src/lib/vat.ts');
const po = load('src/app/admin/purchase-orders/lib/po-display.ts');

test('a form that turns VAT on for a saved document takes the shop rate, not the stored 0', () => {
  assert.equal(editVatRate({ vat_type: 'none', vat_rate: 0 }, 7), 7);
  assert.equal(editVatRate({ vat_type: 'exclude', vat_rate: '7.00' }, 10), 7);
  assert.equal(editVatRate({ vat_type: 'include', vat_rate: 0 }, 10), 0);
  assert.equal(editVatRate({ vat_type: 'include' }, 10), 10);
  assert.equal(editVatRate(null, 10), 10);
});

test('a purchase order shows the rate it was saved with after the setting changes', () => {
  const order = { vat_type: 'exclude', vat_rate: '7.00', purchase_order_total: '1000.00' };
  assert.equal(po.orderVatRate(order, 10), 7);
  assert.equal(po.orderVatSummary(order, 10).total, 1070);
  assert.equal(po.orderVatSummary({ ...order, vat_rate: undefined }, 10).total, 1100);
  assert.equal(po.orderVatSummary({ ...order, vat_type: 'none', vat_rate: 0 }, 10).total, 1000);
});

// A hook called once, as on first render; effects do not run.
const firstRender = (file, name, rate, options) =>
  sourceLoader({
    react: {
      useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
      useMemo: (fn) => fn(),
      useCallback: (fn) => fn,
      useEffect() {},
      useRef: (current) => ({ current }),
    },
    'js-cookie': { get: () => undefined },
    '@/lib/axios': {},
    '@/models/sale-order': class {},
    '@/models/purchase-order': class {},
    '@/models/material': class {},
    '@/models/supplier': class {},
    '@/models/product-unit': { ProductUnitModel: class {} },
    '@/components/LoadErrorBanner': { loadErrorText: String },
    '@/hooks/useVatRate': () => rate,
  }, { crypto: globalThis.crypto })(file)[name](options);

const saleForm = (options) => firstRender('src/app/admin/sale-orders/hooks/useSaleOrderForm.ts', 'useSaleOrderForm', 10, options);
const purchaseForm = (options) => firstRender('src/app/admin/purchase-orders/hooks/usePurchaseOrderForm.ts', 'usePurchaseOrderForm', 10, options);
const saleLine = { sale_order_list_id: 'l', product_name: 'x', sale_order_list_qty: 1, sale_order_list_price: 1000 };
const purchaseLine = { material_id: 'm', product_unit_id: 1, purchase_order_list_qty: 1, purchase_order_list_price: 1000 };

test('the sale order form: an edited order keeps its rate and shipping, a new one takes the shop rate', () => {
  const source = { vat_type: 'exclude', vat_rate: '7.00', sale_order_shipping_fee: '50', saleOrderLists: [saleLine] };
  const edited = saleForm({ mode: 'edit', source });
  assert.equal(edited.vatRate, 7);
  assert.equal(edited.vatSummary.vatAmount, 73.5);
  assert.equal(saleForm({ mode: 'edit', source: { ...source, vat_type: 'none', vat_rate: 0 } }).vatRate, 10);
  assert.equal(saleForm({ mode: 'create' }).vatRate, 10);
});

test('the purchase order form: an edited order keeps its rate, a copied one takes the shop rate', () => {
  const source = { purchase_order_name: 'x', vat_type: 'exclude', vat_rate: '7.00', purchaseOrderLists: [purchaseLine] };
  const edited = purchaseForm({ mode: 'edit', source });
  assert.equal(edited.vatRate, 7);
  assert.equal(edited.vatSummary.vatAmount, 70);
  assert.equal(purchaseForm({ mode: 'create', source }).vatRate, 10);
  assert.equal(purchaseForm({ mode: 'edit', source: { ...source, vat_type: 'none', vat_rate: 0 } }).vatRate, 10);
});

test('the shop rate comes from the route every employee may read', async () => {
  const asked = [];
  const Settings = sourceLoader({
    '@/lib/axios': { get: async (url) => (asked.push(url), { data: { vat_rate: 10 } }) },
  })('src/models/settings.ts').default;
  assert.equal(await new Settings().getVatRate(), 10);
  assert.deepEqual(asked, ['/settings/vat-rate']);
});

test('every screen asks for the rate by that route', async () => {
  let rate;
  let stop;
  const { default: useVatRate } = sourceLoader({
    react: {
      useState: (initial) => [initial, (next) => (rate = next)],
      useEffect: (effect) => (stop = effect()),
    },
    '@/models/settings': {
      __esModule: true,
      default: class {
        getVatRate = async () => '10.00';
      },
    },
  })('src/hooks/useVatRate.ts');
  useVatRate();
  await new Promise((done) => setTimeout(done));
  assert.equal(rate, 10);
  stop();
});
