import test from 'node:test';
import assert from 'node:assert/strict';
import sourceLoader from './load-source.mjs';

// TASK-0434: the supplier form saves whether the supplier is VAT registered. The form is called as a
// function with its state in a list and its children replaced by names; nothing is drawn.
const FORM = { insert: 'insert', update: 'update' };
const NAMED = (name) => Object.assign(() => null, { displayName: name });
const supplier = {
  supplier_name: 'ก', supplier_contact: 'ข', supplier_address: 'ค', supplier_phone: '1', tax_id: '1234567890123',
  payments: [{ payment_id: 'p', account_name: 'a', account_number: '1', account_branch: 'b', bank_name: 'c' }],
};
const jsx = (type, props) => ({ type, props: props ?? {} });

function find(node, match, out = []) {
  if (Array.isArray(node)) node.forEach((child) => find(child, match, out));
  else if (node && typeof node === 'object' && 'props' in node) {
    if (match(node)) out.push(node);
    for (const key of ['children', 'footer']) find(node.props[key], match, out);
  }
  return out;
}

async function open(kind, saved = supplier) {
  const sent = [];
  const state = [];
  let at = 0;
  let effects = [];
  const Select = NAMED('CustomSelect');
  const react = {
    useState: (initial) => {
      const index = at++;
      if (!(index in state)) state[index] = initial;
      return [state[index], (next) => { state[index] = typeof next === 'function' ? next(state[index]) : next; }];
    },
    useCallback: (fn) => fn,
    useEffect: (fn) => effects.push(fn),
  };
  react.default = react;
  class Model {
    getSupplierById = async () => saved;
    createSupplier = async (body) => { sent.push(body); };
    updateSupplier = async (body) => { sent.push(body); };
  }
  const { default: Form } = sourceLoader({
    react,
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'fragment' },
    '@/models/supplier': { __esModule: true, default: Model },
    '@/components/Modal': { __esModule: true, default: NAMED('Modal') },
    '@/components/ActionResultDialog': { __esModule: true, default: NAMED('Dialog') },
    '@/components/CustomSelect': { __esModule: true, default: Select },
  })(`src/app/admin/suppliers/components/${FORM[kind]}.tsx`);
  const draw = () => { at = 0; effects = []; return Form({ isOpen: true, supplierId: 's', onClose() {}, onSuccess() {}, onUpdate() {} }); };
  draw();
  if (kind === 'update') { effects.forEach((run) => run()); await new Promise((done) => setTimeout(done, 5)); }
  else {
    state[0] = { ...state[0], ...supplier };
    state[1] = supplier.payments;
  }
  const select = () => find(draw(), (node) => node.type === Select)[0];
  const submit = async () => {
    const buttons = find(draw(), (node) => node.type === 'button' && /handleSubmit/.test(node.props.onClick?.name));
    await buttons[0].props.onClick({ preventDefault() {} });
    return sent.at(-1);
  };
  return { select, submit, text: () => JSON.stringify(draw()) };
}

test('a new supplier must be said to be VAT registered or not', async () => {
  const form = await open('insert');
  assert.equal(form.select().props.value, '');
  assert.equal(await form.submit(), undefined);
  assert.match(form.text(), /กรุณาเลือกการจด VAT/);
});

for (const kind of ['insert', 'update'])
  for (const registered of [true, false])
    test(`${kind} saves ${registered}`, async () => {
      const form = await open(kind, { ...supplier, is_vat_register: !registered });
      form.select().props.onChange(String(registered));
      const body = await form.submit();
      assert.equal(body.is_vat_register, registered);
      assert.equal('vat_type' in body, false);
    });

for (const registered of [true, false])
  test(`an edit shows ${registered}, and keeps it when left alone`, async () => {
    const form = await open('update', { ...supplier, is_vat_register: registered });
    assert.equal(form.select().props.value, String(registered));
    assert.equal((await form.submit()).is_vat_register, registered);
  });

test('the registration decides the VAT a purchase order starts with', () => {
  const { supplierVatType, supplierVatLabel } = sourceLoader()('src/lib/vat.ts');
  assert.deepEqual([true, false, undefined].map(supplierVatType), ['exclude', 'none', null]);
  assert.deepEqual([true, false, undefined].map(supplierVatLabel), ['จด VAT', 'ไม่จด VAT', '-']);
});

// A component or hook with its state kept between draws, starting from `state` where given.
function stateful(file, name, mocks, globals, state = []) {
  let at = 0;
  const react = {
    useState: (initial) => {
      const index = at++;
      if (!(index in state)) state[index] = typeof initial === 'function' ? initial() : initial;
      return [state[index], (next) => { state[index] = typeof next === 'function' ? next(state[index]) : next; }];
    },
    useMemo: (fn) => fn(),
    useCallback: (fn) => fn,
    useEffect() {},
    useRef: (current) => ({ current }),
  };
  react.default = react;
  const run = sourceLoader({ react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'fragment' }, ...mocks }, globals)(file)[name];
  return (props) => { at = 0; return run(props); };
}

const YES = { supplier_id: 'yes', supplier_name: 'จด', is_vat_register: true };
const NO = { supplier_id: 'no', supplier_name: 'ไม่จด', is_vat_register: false };

async function order(options) {
  let listed = [YES, NO];
  const draw = stateful('src/app/admin/purchase-orders/hooks/usePurchaseOrderForm.ts', 'usePurchaseOrderForm', {
    'js-cookie': { get: () => '{}' },
    '@/models/purchase-order': class {},
    '@/models/material': class {},
    '@/models/supplier': class { getSuppliers = async () => ({ data: listed }); },
    '@/models/product-unit': { ProductUnitModel: class {} },
    '@/components/LoadErrorBanner': { loadErrorText: String },
    '@/hooks/useVatRate': () => 7,
  }, { crypto: globalThis.crypto });
  const form = () => draw(options);
  await form().fetchSuppliers('');
  const pick = (id) => form().setSupplierId(id);
  return { form, pick, vat: () => form().vatType, choose: (vat) => form().setVatType(vat), search: (found) => { listed = found; return form().fetchSuppliers('x'); } };
}

test('a new order starts with the VAT of its supplier, and follows a change of supplier', async () => {
  const { pick, vat } = await order({ mode: 'create' });
  assert.equal(vat(), 'none');
  pick('yes');
  assert.equal(vat(), 'exclude');
  pick('no');
  assert.equal(vat(), 'none');
  pick('yes');
  assert.equal(vat(), 'exclude');
});

test('a VAT that was chosen comes back after an unregistered supplier is passed over', async () => {
  const { pick, vat, choose } = await order({ mode: 'create' });
  choose('include');
  pick('no');
  assert.equal(vat(), 'none');
  choose('exclude');
  assert.equal(vat(), 'none');
  pick('yes');
  assert.equal(vat(), 'include');
  choose('none');
  assert.equal(vat(), 'none');
});

test('the supplier stays known when a search no longer lists it', async () => {
  const { pick, vat, search } = await order({ mode: 'create' });
  pick('yes');
  await search([NO]);
  assert.equal(vat(), 'exclude');
  pick('yes');
  assert.equal(vat(), 'exclude');
  await search([NO]);
  pick('no');
  assert.equal(vat(), 'none');
});

for (const mode of ['create', 'edit']) {
  test(`${mode} from an order whose supplier is no longer registered has no VAT`, async () => {
    const { form, vat } = await order({ mode, source: { purchase_order_name: 'x', supplier_id: 'no', supplier: NO, vat_type: 'exclude', purchaseOrderLists: [] } });
    assert.equal(vat(), 'none');
    assert.equal(form().vatSummary.vatAmount, 0);
  });

  test(`${mode} from an order without VAT of an unregistered supplier gains VAT with a registered one`, async () => {
    const { pick, vat } = await order({ mode, source: { purchase_order_name: 'x', supplier_id: 'no', supplier: NO, vat_type: 'none', purchaseOrderLists: [] } });
    pick('yes');
    assert.equal(vat(), 'exclude');
  });

  test(`${mode} from an order keeps the VAT it was saved with`, async () => {
    for (const vat_type of ['none', 'include']) {
      const { vat } = await order({ mode, source: { purchase_order_name: 'x', supplier_id: 'yes', supplier: YES, vat_type, purchaseOrderLists: [] } });
      assert.equal(vat(), vat_type);
    }
  });
}

test('editing a receipt of an unregistered supplier has no VAT', () => {
  const draw = stateful('src/app/admin/purchase-receipt/hooks/useReceiptForm.ts', 'useReceiptForm', {
    'js-cookie': {}, '@/lib/axios': {}, '@/models/purchase-receipt': class {},
  });
  const order = { supplier: NO, vat_type: 'none', purchaseOrderLists: [] };
  assert.equal(draw({ mode: 'edit', order, receipt: { vat_type: 'exclude', purchaseReceiptLists: [] } }).vatType, 'none');
});

for (const [picked, vat_type, total] of [[YES, 'exclude', 107], [NO, 'none', 100]])
  test(`the Dashboard draft of a supplier "${picked.supplier_name}" is sent with ${vat_type}`, async () => {
    const sent = [];
    const Modal = NAMED('Modal');
    const model = (method, value) => ({ __esModule: true, default: class { [method] = async (body) => (sent.push(body), value); } });
    const file = 'src/components/dashboard/PurchaseDraftDialog.tsx';
    const states = ['m', { material_price: 100 }, '1', picked.supplier_id, '1', [picked], []];
    let at = 0;
    const react = {
      useState: (initial) => { const index = at++; return [index in states ? states[index] : initial, () => {}]; },
      useEffect() {},
    };
    const Dialog = sourceLoader({
      react, 'react/jsx-runtime': { jsx, jsxs: jsx },
      'js-cookie': { __esModule: true, default: { get: () => '{"employee_id":"e"}' } },
      'next/link': { __esModule: true, default: NAMED('Link') },
      '@/components/Modal': { __esModule: true, default: Modal },
      '@/components/CustomSelect': { __esModule: true, default: NAMED('Select') },
      '@/components/Toast': { useToast: () => () => {} },
      '@/models/material': model('getMaterialById'),
      '@/models/supplier': model('getSuppliers'),
      '@/models/product-unit': { ProductUnitModel: class {} },
      '@/models/purchase-order': model('createPurchaseOrder', {}),
      '@/hooks/useVatRate': { __esModule: true, default: () => 7 },
      '@/lib/api-error': { getApiErrorMessage: String },
    })(file).default;
    const page = Dialog({ isOpen: true, onClose() {}, materials: [{ material_id: 'm', material_name: 'x' }] });
    await find(page, (node) => node.type === 'button' && /primary/.test(node.props.className))[0].props.onClick();
    await new Promise((done) => setTimeout(done));
    assert.deepEqual([sent[0].vat_type, sent[0].purchase_order_total], [vat_type, total]);
  });

test('the supplier list and details show the registration', () => {
  const part = (name) => ({ __esModule: true, default: NAMED(name) });
  const Table = NAMED('DataTable');
  const page = stateful('src/app/admin/suppliers/page.tsx', 'default', {
    '@/models/supplier': { __esModule: true, default: class {} },
    './components/insert': part('Insert'), './components/update': part('Update'), './components/detail': part('Detail'),
    '@/components/ConfirmDialog': part('Confirm'), '@/components/ActionResultDialog': part('Result'),
    '@/components/DataTable': { DataTable: Table },
    '@/hooks/usePermissions': { usePermissions: () => ({ can: () => true }) },
  }, {}, [[YES, NO], { total: 2 }, false]);
  const { columns } = find(page({}), (node) => node.type === Table)[0].props;
  const column = columns.find(({ label }) => label === 'เลขผู้เสียภาษี');
  const Detail = sourceLoader({ 'react/jsx-runtime': { jsx, jsxs: jsx }, '@/components/Modal': part('Modal') })('src/app/admin/suppliers/components/detail.tsx').default;
  for (const [row, label] of [[YES, 'จด VAT'], [NO, 'ไม่จด VAT']]) {
    assert.ok(JSON.stringify(column.render(row[column.key], row)).includes(`"${label}"`));
    assert.ok(JSON.stringify(Detail({ isOpen: true, onClose() {}, supplier: { ...supplier, ...row } })).includes(`"${label}"`));
  }
});
