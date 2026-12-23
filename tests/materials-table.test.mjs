import { test } from 'node:test';
import assert from 'node:assert/strict';
import sourceLoader from './load-source.mjs';

// TASK-0482: the materials page is called as a function with its state kept in a list and its children
// replaced by names. What it asks the API for, what each row offers and what a failed load shows are
// checked here; widths are measured in a browser.
const jsx = (type, props) => ({ type, props: props ?? {} });
const same = (actual, expected) => assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected);
const settle = () => new Promise((done) => setTimeout(done, 5));

function find(node, match, out = []) {
  if (Array.isArray(node)) node.forEach((child) => find(child, match, out));
  else if (node && typeof node === 'object' && 'props' in node) {
    if (match(node)) out.push(node);
    find(node.props.children, match, out);
  }
  return out;
}
const text = (node) =>
  Array.isArray(node) ? node.map(text).join('') : node && typeof node === 'object' ? text(node.props?.children) : typeof node === 'boolean' || node == null ? '' : String(node);

const ROW = {
  material_id: 'm1', material_code: 'MT00001', material_name: 'แก้วสเตนเลส', material_description: 'ตัวแก้ว', material_price: '95.00',
  adddate: '2026-09-10T12:00:00Z', color: { color_name: 'Black' }, size: { size_name: '20 ออนซ์' },
};

async function open({ rights = ['add', 'edit', 'delete'], reply = async () => ({ data: [ROW], meta: { total: 1, page: 1, last_page: 1 } }), remove = async () => {} } = {}) {
  const state = [], seen = [], sent = [], removed = [], focused = [];
  let at = 0, effectAt = 0, pending = [];
  const react = {
    useState: (initial) => {
      const i = at++;
      if (!(i in state)) state[i] = typeof initial === 'function' ? initial() : initial;
      return [state[i], (next) => { state[i] = typeof next === 'function' ? next(state[i]) : next; }];
    },
    // The callback of the first draw with the same inputs, as React keeps it.
    useCallback: (run, deps) => {
      const i = at++;
      if (!state[i] || deps.some((dep, n) => dep !== state[i].deps[n])) state[i] = { run, deps };
      return state[i].run;
    },
    // A ref without a value is the list; the others keep theirs.
    useRef: (current) => (state[at++] ??= { current: current ?? { focus: () => focused.push('list') } }),
    useEffect: (run, deps) => {
      const i = effectAt++;
      if (!seen[i] || deps.some((dep, n) => dep !== seen[i][n])) pending.push(run);
      seen[i] = deps;
    },
  };
  react.default = react;
  class Materials {
    getMaterials(...args) { sent.push(args); return reply(...args); }
    deleteMaterial(id) { removed.push(id); return remove(id); }
  }
  class Colors { getAllColors = async () => ({ data: [{ color_name: 'Black' }, { color_name: 'ขาว' }] }); }
  class Sizes { getAllSizes = async () => ({ data: [{ size_name: '20 ออนซ์' }] }); }
  const wrap = (value) => ({ __esModule: true, default: value });
  const load = sourceLoader({
    react,
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'fragment' },
    '@/components/DataTable': { DataTable: 'DataTable' },
    '@/components/FilterChip': wrap('FilterChip'),
    '@/components/LoadErrorBanner': {
      ...wrap('Banner'),
      loadErrorText: (what, error) => `โหลด${what}ไม่สำเร็จ: ${error.message}`,
      failedLabels: (results, labels) => labels.filter((_, i) => results[i].status === 'rejected'),
      partialLoadText: () => null,
    },
    '@/hooks/usePermissions': { usePermissions: () => ({ can: (_menu, right) => rights.includes(right) }) },
    '@/models/material': wrap(Materials),
    '@/models/color': wrap(Colors),
    '@/models/size': wrap(Sizes),
    ...Object.fromEntries(['LoadingSkeleton', 'ConfirmDialog', 'ActionResultDialog'].map((name) => [`@/components/${name}`, wrap(name)])),
    './components/insert': wrap('Insert'), './components/update': wrap('Update'), './components/detail': wrap('Detail'),
  }, { console: { ...console, error() {} }, Error });
  const Page = load('src/app/admin/materials/page.tsx').default;
  const draw = () => {
    let tree;
    // A set during the draw is drawn again, as React does.
    for (let turn = 0; turn < 3; turn++) { at = 0; effectAt = 0; tree = Page(); }
    return tree;
  };
  const flush = async () => { draw(); const runs = pending; pending = []; runs.forEach((run) => run()); await settle(); return draw(); };
  const all = (type) => find(draw(), (node) => node.type === type);
  await flush();
  return {
    sent, removed, focused, flush, all, draw,
    table: () => all('DataTable')[0].props,
    chip: (label) => all('FilterChip').find((node) => node.props.label === label).props,
    button: (label) => find(draw(), (node) => node.type === 'button' && text(node) === label)[0].props,
    menu: () => all('DataTable')[0].props.rowActions.items(ROW),
    hidden: () => find(draw(), (node) => node.type === 'div' && 'hidden' in node.props)[0].props.hidden,
  };
}

test('every fact of a material is still in its row, and a missing one reads "-"', async () => {
  const { table } = await open();
  const { columns, cardTitleKey } = table();
  const row = (item) => columns.map((column) => text(column.render(item[column.key], item)));
  same(columns.map((column) => column.label), ['วัตถุดิบ', 'สี / ขนาด', 'ราคา', 'วันที่เพิ่ม']);
  assert.equal(cardTitleKey, 'material_name');
  same(row(ROW), ['แก้วสเตนเลสMT00001\u00a0· ตัวแก้ว', 'Black20 ออนซ์', '฿95.00', '10 ก.ย. 2569']);
  same(row({ ...ROW, material_code: undefined, material_description: '', color: undefined, size: undefined }).slice(0, 2), ['แก้วสเตนเลส-\u00a0· -', '--']);
});

test('search, filters, sort and page are asked for as before', async () => {
  const page = await open();
  const last = () => page.sent.at(-1);
  same(last(), [1, 10, '', null, 'ASC', {}]);
  page.table().onPageChange(2);
  await page.flush();
  same(last(), [2, 10, '', null, 'ASC', {}]);
  // The table header sent names in lower case, and a new filter starts at page 1.
  page.chip('สี').onChange([page.chip('สี').options[0].value]);
  await page.flush();
  same(last(), [1, 10, '', null, 'ASC', { color: ['black'] }]);
  page.chip('ขนาด').onChange(['20 ออนซ์']);
  page.table().onSortChange({ key: 'material_price', direction: 'DESC' });
  await page.flush();
  same(last(), [1, 10, '', 'material_price', 'DESC', { color: ['black'], size: ['20 ออนซ์'] }]);
  find(page.draw(), (node) => node.type === 'input')[0].props.onChange({ target: { value: ' แก้ว ' } });
  page.button('ค้นหา').onClick();
  await page.flush();
  same(last(), [1, 10, 'แก้ว', 'material_price', 'DESC', { color: ['black'], size: ['20 ออนซ์'] }]);
  same(page.table().activeFilters, ['ค้นหา: แก้ว', 'สี: Black', 'ขนาด: 20 ออนซ์']);
  page.chip('สี').onChange([]);
  await page.flush();
  same(last()[5], { size: ['20 ออนซ์'] });
  page.table().onClearFilters();
  await page.flush();
  same(last(), [1, 10, '', 'material_price', 'DESC', {}]);
  same(page.focused, ['list']);
  same(page.table().activeFilters, []);
});

for (const [rights, labels] of [
  [[], ['ดูรายละเอียด']],
  [['edit'], ['ดูรายละเอียด', 'แก้ไข']],
  [['delete'], ['ดูรายละเอียด', 'ลบ']],
  [['edit', 'delete'], ['ดูรายละเอียด', 'แก้ไข', 'ลบ']],
]) {
  test(`the row menu offers ${labels.join(', ')} to rights [${rights}]`, async () => {
    const page = await open({ rights });
    same(page.menu().map((item) => item.label), labels);
  });
}

test('each command of the row menu, and the name, open their own dialog', async () => {
  const page = await open();
  const press = (label) => page.menu().find((item) => item.label === label).onSelect();
  press('ดูรายละเอียด');
  assert.equal(page.all('Detail')[0].props.isOpen, true);
  page.all('Detail')[0].props.onClose();
  find(page.table().columns[0].render(null, ROW), (node) => node.type === 'button')[0].props.onClick();
  assert.equal(page.all('Detail')[0].props.isOpen, true);
  page.all('Detail')[0].props.onClose();
  press('แก้ไข');
  assert.equal(page.all('Update')[0].props.isOpen, true);
  page.all('Update')[0].props.onClose();
  press('ลบ');
  assert.equal(page.all('ConfirmDialog')[0].props.isOpen, true);
  page.all('ConfirmDialog')[0].props.onCancel();
  same(page.removed, []);
  press('ลบ');
  await page.all('ConfirmDialog')[0].props.onConfirm();
  same(page.removed, ['m1']);
  // The deleted row took the focused button with it.
  page.all('ActionResultDialog')[0].props.onClose();
  same(page.focused, ['list']);
});

test('a failed first load shows the error without "ไม่พบข้อมูล", and trying again brings the rows', async () => {
  let fail = true;
  const page = await open({ reply: async () => { if (fail) throw new Error('ระบบขัดข้อง'); return { data: [ROW], meta: { total: 1, page: 1, last_page: 1 } }; } });
  assert.equal(page.hidden(), true);
  const banner = () => page.all('Banner')[1].props;
  assert.match(banner().message, /ระบบขัดข้อง/);
  fail = false;
  banner().onRetry();
  same(page.focused, ['list']);
  assert.equal(page.table().loading, true, 'rows are drawn as loading, not as none');
  await page.flush();
  assert.equal(page.hidden(), false);
  assert.equal(banner().message, null);
  assert.equal(page.table().data.length, 1);
  // A later failure keeps the rows already on screen.
  fail = true;
  page.table().onPageChange(2);
  await page.flush();
  assert.equal(page.hidden(), false);
  assert.match(banner().message, /ระบบขัดข้อง/);
});

for (const late of ['answer', 'failure']) {
  test(`a late ${late} to an older filter does not replace the newest result`, async () => {
    const waiting = [];
    const page = await open({ reply: () => new Promise((done, fail) => waiting.push({ done, fail })) });
    const answer = (name) => ({ data: [{ ...ROW, material_name: name }], meta: { total: 1, page: 1, last_page: 1 } });
    waiting[0].done(answer('ทั้งหมด'));
    await settle();
    page.chip('สี').onChange(['black']);
    await page.flush();
    page.chip('สี').onChange(['black', 'ขาว']);
    await page.flush();
    const [, older, newer] = waiting;
    if (late === 'answer') {
      newer.done(answer('สองสี'));
      await settle();
      older.done(answer('สีเดียว'));
    } else {
      older.fail(new Error('ช้า'));
      await settle();
      assert.equal(page.table().disabled, true, 'the newest request is still on its way');
      newer.done(answer('สองสี'));
    }
    await settle();
    same(page.table().data.map((row) => row.material_name), ['สองสี']);
    assert.equal(page.all('Banner')[1].props.message, null);
    assert.equal(page.table().disabled, false);
  });
}

test('a filter chosen while a row is being deleted is kept by the reload after it', async () => {
  let deleted;
  const page = await open({ remove: () => new Promise((done) => { deleted = done; }) });
  page.menu().find((item) => item.label === 'ลบ').onSelect();
  const confirming = page.all('ConfirmDialog')[0].props.onConfirm();
  page.chip('สี').onChange(['black']);
  await page.flush();
  deleted();
  await confirming;
  await page.flush();
  same(page.sent.map((args) => [args[0], args[5]]), [[1, {}], [1, { color: ['black'] }], [1, { color: ['black'] }]]);
  assert.equal(page.table().disabled, false);
});

test('deleting the only row of a page asks once for the page before it; add and edit ask again', async () => {
  const page = await open();
  page.table().onPageChange(2);
  await page.flush();
  page.menu().find((item) => item.label === 'ลบ').onSelect();
  await page.all('ConfirmDialog')[0].props.onConfirm();
  await page.flush();
  page.all('Insert')[0].props.onSuccess();
  await page.flush();
  page.menu().find((item) => item.label === 'แก้ไข').onSelect();
  page.all('Update')[0].props.onSuccess();
  await page.flush();
  same(page.sent.map((args) => args[0]), [1, 2, 1, 1, 1]);
});

for (const outcome of ['answered', 'failed']) {
  test(`a delete is reported as done only after the list has ${outcome}`, async () => {
    const waiting = [];
    const page = await open({ reply: () => new Promise((done, fail) => waiting.push({ done, fail })) });
    const list = (data) => ({ data, meta: { total: data.length, page: 1, last_page: 1 } });
    waiting[0].done(list([ROW]));
    await settle();
    page.menu().find((item) => item.label === 'ลบ').onSelect();
    await page.all('ConfirmDialog')[0].props.onConfirm();
    await page.flush();
    const result = () => page.all('ActionResultDialog')[0].props;
    // The deleted row is still drawn here, so closing the report now would lose focus with it.
    assert.equal(page.table().data.length, 1);
    assert.equal(result().isOpen, false);
    if (outcome === 'answered') waiting[1].done(list([]));
    else waiting[1].fail(new Error('ระบบขัดข้อง'));
    await settle();
    same([result().isOpen, result().status], [true, 'success']);
  });
}

test('a refused delete is reported at once, without asking for the list again', async () => {
  const page = await open({ remove: async () => { throw new Error('ถูกใช้งานอยู่'); } });
  page.menu().find((item) => item.label === 'ลบ').onSelect();
  await page.all('ConfirmDialog')[0].props.onConfirm();
  const result = page.all('ActionResultDialog')[0].props;
  same([result.isOpen, result.status, result.message, page.sent.length], [true, 'error', 'ถูกใช้งานอยู่', 1]);
});

test('a page opened while the only row of another is being deleted stays open', async () => {
  let deleted;
  const page = await open({ remove: () => new Promise((done) => { deleted = done; }) });
  page.table().onPageChange(3);
  await page.flush();
  page.menu().find((item) => item.label === 'ลบ').onSelect();
  const confirming = page.all('ConfirmDialog')[0].props.onConfirm();
  page.table().onPageChange(2);
  await page.flush();
  deleted();
  await confirming;
  await page.flush();
  same(page.sent.map((args) => args[0]), [1, 3, 2, 2]);
});
