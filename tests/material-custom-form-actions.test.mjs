import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AxiosError } from 'axios';
import sourceLoader from './load-source.mjs';

// TASK-0480: the four forms are called as functions with their state kept in a list and their children
// replaced by names, so what a press sends and shows is checked without a browser.
const jsx = (type, props) => ({ type, props: props ?? {} });
const named = (name) => Object.assign(() => null, { displayName: name });
const same = (actual, expected) => assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected);
const settle = () => new Promise((done) => setTimeout(done, 5));

function find(node, match, out = []) {
  if (Array.isArray(node)) node.forEach((child) => find(child, match, out));
  else if (node && typeof node === 'object' && 'props' in node) {
    if (match(node)) out.push(node);
    for (const key of ['children', 'footer']) find(node.props[key], match, out);
  }
  return out;
}

function mount(file, name, props, { models = {}, active = null } = {}) {
  const state = [];
  const refs = [];
  const seen = [];
  const focused = [];
  let at = 0, refAt = 0, effectAt = 0, pending = [];
  const react = {
    useState: (initial) => {
      const i = at++;
      if (!(i in state)) state[i] = typeof initial === 'function' ? initial() : initial;
      return [state[i], (next) => { state[i] = typeof next === 'function' ? next(state[i]) : next; }];
    },
    useRef: (current) => (refs[refAt++] ??= { current }),
    useEffect: (run, deps) => {
      const i = effectAt++;
      if (!seen[i] || deps.some((dep, n) => dep !== seen[i][n])) pending.push(run);
      seen[i] = deps;
    },
  };
  react.default = react;
  const document = { activeElement: active, getElementById: (id) => ({ focus: () => focused.push(id) }) };
  const parts = { Modal: named('Modal'), Dialog: named('Dialog'), Select: named('Select'), Banner: named('Banner'), Fields: named('Fields') };
  const wrap = (value) => ({ __esModule: true, default: value });
  const load = sourceLoader({
    react,
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'fragment' },
    '@/components/Modal': wrap(parts.Modal),
    '@/components/ActionResultDialog': wrap(parts.Dialog),
    '@/components/CustomSelect': wrap(parts.Select),
    '@/components/LoadErrorBanner': { ...wrap(parts.Banner), loadErrorText: (what, error) => `โหลด${what}ไม่สำเร็จ: ${error.message}` },
    ...Object.fromEntries(Object.entries(models).map(([path, model]) => [path, wrap(model)])),
    // The page and its errors share one realm in a browser, so `instanceof Error` must hold here too.
  }, { document, Error });
  const Form = load(file)[name];
  // Inner parts (labels, messages) are drawn too; the stand-ins above are left as they are.
  const expand = (node) => {
    if (Array.isArray(node)) return node.map(expand);
    if (!node || typeof node !== 'object' || !('props' in node)) return node;
    if (typeof node.type === 'function' && !Object.values(parts).includes(node.type) && !/MaterialFields/.test(node.type.name)) return expand(node.type(node.props));
    const props = { ...node.props };
    for (const key of ['children', 'footer']) if (key in props) props[key] = expand(props[key]);
    return { ...node, props };
  };
  const draw = () => {
    let tree;
    // A set during the draw is drawn again, as React does.
    for (let turn = 0; turn < 3; turn++) { at = 0; refAt = 0; effectAt = 0; tree = Form(props); }
    return expand(tree);
  };
  const flush = async () => { draw(); const runs = pending; pending = []; runs.forEach((run) => run()); await settle(); return draw(); };
  const byId = (id) => find(draw(), (node) => node.props.id === id)[0];
  return {
    parts, focused, document, refs, draw, flush, byId,
    first: (type) => find(draw(), (node) => node.type === type || node.type?.name === type)[0],
    type: (id, value) => byId(id).props.onChange(byId(id).type === parts.Select ? value : { target: { value } }),
    submit: () => find(draw(), (node) => node.type === 'form')[0].props.onSubmit({ preventDefault() {} }),
    words: (id) => byId(`${id}-error`)?.props.children,
  };
}

const answer = (status, message) => Object.assign(new AxiosError(message, 'E', {}, {}, { status, data: { message } }));
const FILE = 'src/app/admin/custom-templates/components/CatalogModals.tsx';
const TYPES = [{ custom_product_type_id: 'u1', type_name: 'แก้ว', sale_unit: 'ชิ้น', is_active: true }];

function catalog(name, reply) {
  const sent = [], calls = [];
  const save = async (body) => { sent.push(body); return reply(body); };
  class Model { createType = save; createTemplate = save; }
  const form = mount(FILE, name, {
    isOpen: true, types: TYPES, onClose: () => calls.push('close'), onSaved: () => calls.push('saved'), onCreated: (id) => calls.push(id),
  }, { models: { '@/models/custom-catalog': Model } });
  return { ...form, sent, calls };
}

const CASES = {
  TypeModal: { good: { 'type-code': 'mug', 'type-name': 'แก้ว', 'type-unit': 'ใบ' }, body: { type_code: 'mug', type_name: 'แก้ว', sale_unit: 'ใบ' }, code: 'type-code', blank: { 'type-unit': '' }, taken: 'รหัสประเภทงานนี้ถูกใช้แล้ว', done: ['saved', 'close'] },
  TemplateModal: { good: { 'tpl-code': 'mug-1', 'tpl-name': 'แก้ว', 'tpl-type': 'u1' }, body: { template_code: 'MUG-1', template_name: 'แก้ว', custom_product_type_id: 'u1' }, code: 'tpl-code', blank: {}, taken: 'รหัสแบบสินค้านี้ถูกใช้แล้ว', done: ['t1', 'close'] },
};

for (const [name, item] of Object.entries(CASES)) {
  const fill = (form) => Object.entries(item.good).forEach(([id, value]) => form.type(id, value));

  test(`${name}: an empty form sends nothing, and mending one field clears only its words`, async () => {
    const form = catalog(name, () => ({}));
    Object.entries(item.blank).forEach(([id, value]) => form.type(id, value));
    await form.submit();
    const ids = Object.keys(item.good);
    for (const id of ids) assert.ok(form.words(id), id);
    same(form.sent, []);
    same(form.focused, [item.code]);
    form.type(ids[2], item.good[ids[2]]);
    same(ids.map((id) => Boolean(form.words(id))), [true, true, false]);
  });

  test(`${name}: a taken code is said under the code, other refusals at the end of the form`, async () => {
    let reply = answer(409, item.taken);
    const form = catalog(name, () => { throw reply; });
    fill(form);
    await form.submit();
    assert.equal(form.words(item.code), item.taken);
    same(form.focused, [item.code]);
    reply = answer(409, 'มีผู้ใช้อื่นกำลังแก้ไขข้อมูลนี้อยู่');
    await form.submit();
    assert.equal(form.words(item.code), undefined);
    assert.match(JSON.stringify(form.draw()), /มีผู้ใช้อื่นกำลังแก้ไขข้อมูลนี้อยู่/);
    same(form.sent, [item.body, item.body]);
    assert.equal(form.byId(item.code).props.value, item.body[Object.keys(item.body)[0]]);
  });

  test(`${name}: the × does not close the form while it saves`, async () => {
    let finish;
    const form = catalog(name, () => new Promise((done) => { finish = done; }));
    fill(form);
    const saving = form.submit();
    // No "not saved yet" question either: the save is on its way.
    assert.equal(form.first(form.parts.Modal).props.guardUnsaved, false);
    form.first(form.parts.Modal).props.onClose();
    same(form.calls, []);
    finish({ custom_template_id: 't1' });
    await saving;
    same(form.calls, item.done);
  });
}

const GOOD = { name: 'แก้ว', description: 'เปล่า', price: '45.5', colorId: 2, sizeId: 9 };
const BODY = { material_name: 'แก้ว', material_description: 'เปล่า', material_price: 45.5, size_id: 9, color_id: 2 };
const SAVED = { material_id: 'm1', material_name: 'แก้ว', material_description: 'เปล่า', material_price: '45.50', size_id: 9, color_id: 2 };

for (const kind of ['insert', 'update'])
  test(`material ${kind}: a wrong field stops the request; a good form sends it, and the × waits for the answer`, async () => {
    const sent = [], calls = [];
    let finish;
    const save = (body) => { sent.push(body); return new Promise((done) => { finish = done; }); };
    class Model { createMaterial = save; updateMaterial = save; }
    class Lists { getAllColors = async () => ({ data: [] }); getAllSizes = async () => ({ data: [] }); }
    const form = mount(`src/app/admin/materials/components/${kind}.tsx`, 'default', {
      isOpen: true, initialData: SAVED, onClose: () => calls.push('close'), onSuccess: () => calls.push('done'),
    }, { models: { '@/models/material': Model, '@/models/color': Lists, '@/models/size': Lists } });
    const fields = () => form.first('MaterialFields').props;
    if (kind === 'update') same(fields().values, { ...GOOD, price: '45.50' });
    fields().onChange({ ...GOOD, price: '', sizeId: 0 }, {});
    // Not awaited: a form that wrongly sends would wait here for an answer that never comes.
    form.submit();
    await settle();
    same(sent, []);
    same(Object.keys(fields().errors), ['price', 'sizeId']);
    same(form.focused, ['material-price']);
    fields().onChange(GOOD, {});
    const saving = form.submit();
    // No "not saved yet" question either: the save is on its way.
    assert.equal(form.first(form.parts.Modal).props.guardUnsaved, false);
    form.first(form.parts.Modal).props.onClose();
    same(calls, []);
    finish();
    await saving;
    same(sent, [kind === 'update' ? { material_id: 'm1', ...BODY } : BODY]);
  });

function options(fail) {
  const ask = (what, data) => async () => { if (fail.has(what)) throw new Error('ระบบขัดข้อง'); return { data }; };
  // Only the calls that fetch every page exist, so a form asking for one page breaks here.
  class Colors { getAllColors = ask('color', Array.from({ length: 12 }, (_, i) => ({ color_id: i + 1, color_name: `c${i}`, color_hex: '#000' }))); }
  class Sizes { getAllSizes = ask('size', Array.from({ length: 11 }, (_, i) => ({ size_id: i + 1, size_name: `s${i}` }))); }
  const changes = [];
  const form = mount('src/app/admin/materials/components/material-fields.tsx', 'default', {
    values: { ...GOOD, name: '' }, errors: { name: 'x', colorId: 'y' }, onChange: (...args) => changes.push(args), disabled: false,
  }, { models: { '@/models/color': Colors, '@/models/size': Sizes } });
  return { ...form, changes };
}

test('material fields: every colour and size can be chosen, and a choice clears only its own words', async () => {
  const form = options(new Set());
  await form.flush();
  assert.equal(form.byId('material-colorId').props.options.length, 12);
  assert.equal(form.byId('material-sizeId').props.options.length, 11);
  assert.equal(form.first(form.parts.Banner), undefined);
  form.type('material-colorId', '12');
  same(form.changes, [[{ ...GOOD, name: '', colorId: 12 }, { name: 'x' }]]);
});

for (const [stays, focus] of [[true, ['material-sizeId']], [false, []]])
  test(`material fields: a failed list is said and can be asked for again; focus ${stays ? 'goes from the button to that list' : 'is left where the person went'}`, async () => {
    const fail = new Set(['size']);
    const form = options(fail);
    await form.flush();
    assert.equal(form.first(form.parts.Banner).props.message, 'โหลดขนาดไม่สำเร็จ: ระบบขัดข้อง');
    assert.equal(form.byId('material-colorId').props.options.length, 12);
    form.refs[0].current = { contains: () => stays };
    fail.clear();
    form.first(form.parts.Banner).props.onRetry();
    await form.flush();
    assert.equal(form.first(form.parts.Banner), undefined);
    assert.equal(form.byId('material-sizeId').props.options.length, 11);
    same(form.focused, focus);
  });
