import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { find, settle, text } from './list-page-harness.mjs';
import sourceLoader from './load-source.mjs';

// TASK-0485: what the per-menu permission table shows, names, sends and focuses. Its component is called as a
// function with the state kept in a list; widths, card layout and real keyboard use are checked in a browser.
const same = (actual, expected) => assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected);
const jsx = (type, props, key) => ({ type, key, props: props ?? {} });
const wrap = (value) => ({ __esModule: true, default: value });

const ACTIONS = ['ดู', 'เพิ่ม', 'แก้ไข', 'ลบ', 'อนุมัติ', 'ไม่อนุมัติ'];
const FLAGS = ['view', 'add', 'edit', 'delete', 'approve', 'reject'].map((action) => `permission_${action}`);
const menu = (menu_id, menu_name, granted = []) => ({
  menu_id, menu_name, menu_group: 'development', menu_number: 1, menu_url: '',
  ...Object.fromEntries(FLAGS.map((flag) => [flag, granted.includes(flag)])),
});
const MENUS = () => [
  menu('m1', 'colors', ['permission_view', 'permission_add']),
  menu('m2', 'categories'),
  menu('m3', 'employee_permissions', ['permission_view']),
];
const NAMES = ['สีของสินค้า', 'ประเภทสินค้า', 'employee_permissions'];

async function open({ canEdit = true, save } = {}) {
  const state = [], seen = [], focused = [], sent = [], dirty = [], saved = [], styles = [], cleanups = [], doc = { body: {}, activeElement: {} }, listeners = new Map();
  let at = 0, effectAt = 0, pending = [], kids = [], kid = null;
  const changed = (before, deps) => !before || deps.some((dep, i) => dep !== before[i]);
  const memo = (make, deps) => {
    const i = at++;
    if (changed(state[i]?.deps, deps)) state[i] = { value: make(), deps };
    return state[i].value;
  };
  const react = {
    useState: (initial) => {
      const i = at++;
      if (!(i in state)) state[i] = typeof initial === 'function' ? initial() : initial;
      return [state[i], (next) => { state[i] = typeof next === 'function' ? next(state[i]) : next; }];
    },
    useMemo: memo,
    useCallback: (run, deps) => memo(() => run, deps),
    // A small component keeps its own ref, to a stand-in element, so its effect can run while it is drawn.
    useRef: (current) => (kid ? (kid.ref ??= { current: {} }) : (state[at++] ??= { current })),
    useEffect: (run, deps) => {
      if (kid) {
        if (changed(kid.deps, deps)) run();
        kid.deps = deps;
        return;
      }
      const i = effectAt++;
      if (changed(seen[i], deps)) pending.push(() => { cleanups[i]?.(); cleanups[i] = run(); });
      seen[i] = deps;
    },
  };
  react.default = react;
  const methods = {
    getPermissions: async () => ({ menus: MENUS() }),
    savePermissions: async (id, body) => {
      sent.push([id, JSON.parse(JSON.stringify(body))]);
      return save ? save(body) : { menus: MENUS().map((row) => ({ ...row, ...body.permissions.find((p) => p.menu_id === row.menu_id) })) };
    },
  };
  const load = sourceLoader({
    react,
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'fragment' },
    get '../permission-matrix.css'() { styles.push('permission-matrix.css'); return {}; },
    '@/models/employee-license': wrap(class { constructor() { Object.assign(this, methods); } }),
    '@/components/ActionResultDialog': wrap('ActionResultDialog'),
  }, {
    Error, document: doc,
    window: { addEventListener: (name, run) => listeners.set(name, run), removeEventListener: (name) => listeners.delete(name) },
  });
  const View = load('src/app/admin/license/components/permission-matrix.tsx').default;
  // The table's own small components are drawn too, so a test reads the elements a person meets.
  let drawn = 0;
  const expand = (node) => {
    if (Array.isArray(node)) return node.map(expand);
    if (!node || typeof node !== 'object' || !('props' in node)) return node;
    if (typeof node.type === 'function') {
      kid = kids[drawn] ??= {};
      drawn += 1;
      return expand(node.type(node.props));
    }
    return { ...node, props: { ...node.props, children: expand(node.props.children) } };
  };
  const draw = () => {
    at = 0; effectAt = 0;
    const tree = View({
      license: { license_id: 'l1', license_name: 'คลังสินค้า' }, canEdit, isOwnLicense: false,
      onDirtyChange: (value) => dirty.push(value), onSaved: () => saved.push(true),
    });
    drawn = 0;
    const full = expand(tree);
    kid = null;
    find(full, (node) => node.type === 'h2' || node.type === 'button').forEach((node) => {
      if (node.props.ref) node.props.ref.current = { focus: () => focused.push(text(node)) };
    });
    return full;
  };
  const flush = async () => {
    draw();
    const runs = pending;
    pending = [];
    runs.forEach((run) => run());
    await settle();
    return draw();
  };
  await flush();
  const boxes = () => find(draw(), (node) => node.props.type === 'checkbox').map((node) => node.props);
  const box = (name) => boxes().find((props) => props['aria-label'] === name);
  return {
    draw, flush, boxes, box, sent, dirty, saved, styles, focused, listeners,
    loseFocus: () => { doc.activeElement = doc.body; },
    tick: async (name) => {
      box(name).onChange({ target: { checked: !box(name).checked } });
      await flush();
    },
    button: (label) => find(draw(), (node) => node.type === 'button' && text(node) === label)[0]?.props,
    save: async function () { this.button('บันทึกสิทธิ์').onClick(); await flush(); },
    alert: () => text(find(draw(), (node) => node.props.role === 'alert')),
    result: () => find(draw(), (node) => node.type === 'ActionResultDialog')[0].props,
  };
}
const granted = (body, id) => FLAGS.filter((flag) => body.permissions.find((row) => row.menu_id === id)[flag]);

test('every box names its action and its menu, and the column boxes are only there for an editor', async () => {
  const rows = NAMES.flatMap((name) => [`ทุกการกระทำของ ${name}`, ...ACTIONS.map((action) => `${action} ${name}`)]);
  const editor = await open();
  same(editor.boxes().map((props) => props['aria-label']), [...ACTIONS.map((action) => `${action} ทุกเมนู`), ...rows]);
  assert.ok(editor.boxes().every((props) => !props.disabled));
  const reader = await open({ canEdit: false });
  same(reader.boxes().map((props) => props['aria-label']), rows);
  assert.ok(reader.boxes().every((props) => props.disabled));
  assert.equal(reader.button('บันทึกสิทธิ์'), undefined);
});

test('the text beside a box on a card is the start of its accessible name', async () => {
  const page = await open();
  const labels = find(page.draw(), (node) => node.type === 'label');
  assert.equal(labels.length, 6 + 3 * 7);
  for (const label of labels) {
    const name = find(label, (node) => node.type === 'input')[0].props['aria-label'];
    assert.ok(text(label) && name.startsWith(text(label)), `${name}: "${text(label)}"`);
    // Hidden from a screen reader, which already has the name.
    same(find(label, (node) => node.type === 'span').map((node) => [node.props.className, node.props['aria-hidden']]), [['ka-perm__act', 'true']]);
  }
});

test('the table keeps its roles when it is laid out as cards', async () => {
  const table = find((await open()).draw(), (node) => node.type === 'table');
  const missing = find(table, (node) => ['table', 'thead', 'tbody', 'tr', 'th', 'td'].includes(node.type) && !node.props.role);
  same(missing.map((node) => node.type), []);
});

test('a menu is followed by the pages it controls and nothing else', async () => {
  const page = await open();
  const heads = find(page.draw(), (node) => node.type === 'th' && node.props.scope === 'row');
  same(heads.map((head) => text(head)), [
    'สีของสินค้า/admin/colors', 'ประเภทสินค้า/admin/categories', 'employee_permissionsไม่ได้คุมหน้าใดใน Admin',
  ]);
});

test('only the ticks that differ from the saved ones are marked, until they are put back', async () => {
  const page = await open();
  const marked = () => page.boxes().filter((props) => props['aria-describedby']).map((props) => props['aria-label']);
  same(marked(), []);
  await page.tick('แก้ไข สีของสินค้า');
  await page.tick('เพิ่ม สีของสินค้า');
  same(marked(), ['เพิ่ม สีของสินค้า', 'แก้ไข สีของสินค้า']);
  const id = page.box('แก้ไข สีของสินค้า')['aria-describedby'];
  assert.equal(text(find(page.draw(), (node) => node.props.id === id)), 'แก้แล้ว ยังไม่บันทึก');
  await page.tick('เพิ่ม สีของสินค้า');
  same(marked(), ['แก้ไข สีของสินค้า']);
  page.button('คืนค่าเดิม').onClick();
  same(page.focused, ['สิทธิ์รายเมนู: คลังสินค้า']);
  await page.flush();
  same(marked(), []);
});

test('a changed menu wears the badge, and each changed tick its own mark', async () => {
  const page = await open();
  const badges = () => find(page.draw(), (node) => node.type === 'th' && text(node).includes('แก้แล้ว')).map((node) => text(node));
  const edited = () => page.boxes().filter((props) => props.className.includes('ka-perm__edited')).map((props) => props['aria-label']);
  same([badges(), edited()], [[], []]);
  await page.tick('แก้ไข ประเภทสินค้า');
  same(badges(), ['ประเภทสินค้าแก้แล้ว/admin/categories']);
  same(edited(), ['แก้ไข ประเภทสินค้า']);
  const count = () => text(find(page.draw(), (node) => node.props['aria-live'] === 'polite'));
  assert.equal(count(), 'มีการเปลี่ยน 1 เมนูที่ยังไม่บันทึก');
  await page.tick('ลบ ประเภทสินค้า');
  await page.tick('ลบ สีของสินค้า');
  assert.equal(count(), 'มีการเปลี่ยน 2 เมนูที่ยังไม่บันทึก');
});

test('every class the stylesheet lays out is on the table, the same in the header and in each row', async () => {
  const used = new Set(), classes = (node) => (node.props.className ?? '').split(' ').filter(Boolean);
  for (const canEdit of [true, false]) {
    const page = await open({ canEdit });
    if (canEdit) await page.tick('แก้ไข สีของสินค้า');
    const tree = page.draw();
    find(tree, (node) => classes(node).length > 0).forEach((node) => classes(node).forEach((name) => used.add(name)));
    const cells = (row) => find(row, (node) => node.type === 'th' || node.type === 'td').slice(1).map((node) => classes(node).join(' '));
    const [head, ...rows] = find(tree, (node) => node.type === 'tr').map(cells).filter((row) => row.length > 0);
    same(head.map((name) => name.split(' ')[0]), ['ka-perm__all', ...Array(6).fill('ka-perm__tick')]);
    same(rows, Array(3).fill(head));
  }
  const css = readFileSync(new URL('../src/app/admin/license/permission-matrix.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const wanted = [...new Set(css.match(/\.ka-[\w-]+/g).map((name) => name.slice(1)))];
  assert.ok(wanted.includes('ka-table-scroll') && wanted.includes('ka-perm__every'));
  same(wanted.filter((name) => !used.has(name)), []);
});

test('the table loads its stylesheet, and only a reader gets the drawn ticks', async () => {
  for (const [canEdit, expected] of [[true, 'ka-perm'], [false, 'ka-perm ka-perm--readonly']]) {
    const page = await open({ canEdit });
    same(page.styles, ['permission-matrix.css']);
    const wrapper = find(page.draw(), (node) => node.type === 'div' && /(^| )ka-perm( |$)/.test(node.props.className ?? ''));
    same(wrapper.map((node) => node.props.className), [expected]);
    assert.equal(find(wrapper, (node) => node.type === 'table').length, 1);
  }
});

test('a row or column box is full, partial or empty with the ticks on screen', async () => {
  const page = await open();
  const state = (name) => {
    const box = page.box(name);
    assert.ok(!(box.checked && box.ref.current.indeterminate), `${name}: a dash would cover its tick`);
    return box.checked ? 'all' : box.ref.current.indeterminate ? 'some' : 'none';
  };
  const states = () => ['ทุกการกระทำของ สีของสินค้า', 'ทุกการกระทำของ ประเภทสินค้า', 'ดู ทุกเมนู', 'ลบ ทุกเมนู'].map(state);
  same(states(), ['some', 'none', 'some', 'none']);
  await page.tick('ดู ประเภทสินค้า');
  same(states(), ['some', 'some', 'all', 'none']);
  await page.tick('ทุกการกระทำของ ประเภทสินค้า');
  same(states(), ['some', 'all', 'all', 'some']);
  await page.tick('ดู ทุกเมนู');
  same(states(), ['some', 'some', 'none', 'some']);
  same(['สีของสินค้า', 'ประเภทสินค้า', 'employee_permissions'].map((name) => page.box(`ดู ${name}`).checked), [false, false, false]);
  await page.tick('ดู ทุกเมนู');
  await page.tick('ทุกการกระทำของ ประเภทสินค้า');
  same(states(), ['some', 'none', 'some', 'none']);
});

test('nothing can be changed or sent twice while a save is on its way', async () => {
  let answer;
  const page = await open({ save: () => new Promise((resolve) => { answer = resolve; }) });
  assert.ok(page.button('บันทึกสิทธิ์').disabled && page.button('คืนค่าเดิม').disabled);
  await page.tick('แก้ไข สีของสินค้า');
  assert.ok(!page.button('บันทึกสิทธิ์').disabled && !page.button('คืนค่าเดิม').disabled);
  await page.save();
  same(page.boxes().filter((props) => !props.disabled).map((props) => props['aria-label']), []);
  assert.ok(page.button('กำลังบันทึก…').disabled && page.button('คืนค่าเดิม').disabled);
  same(page.saved, []);
  answer({ menus: MENUS() });
  await page.flush();
  same(page.saved, [true]);
  assert.ok(page.boxes().every((props) => !props.disabled));
});

test('a cell, a row and a column tick reach the API as the whole set', async () => {
  const page = await open();
  await page.tick('ลบ สีของสินค้า');
  await page.tick('ทุกการกระทำของ ประเภทสินค้า');
  await page.tick('อนุมัติ ทุกเมนู');
  assert.equal(page.dirty.at(-1), true);
  let held = 0;
  page.listeners.get('beforeunload')({ preventDefault: () => { held += 1; } });
  assert.equal(held, 1);
  await page.save();
  const [id, body] = page.sent[0];
  assert.equal(id, 'l1');
  same(body.permissions.map((row) => Object.keys(row).sort()), Array(3).fill(['menu_id', ...FLAGS].sort()));
  same(granted(body, 'm1'), ['permission_view', 'permission_add', 'permission_delete', 'permission_approve']);
  same(granted(body, 'm2'), FLAGS);
  same(granted(body, 'm3'), ['permission_view', 'permission_approve']);
  await page.flush();
  assert.equal(page.dirty.at(-1), false);
  assert.ok(!page.listeners.has('beforeunload'));
});

test('closing the saved message moves focus to the heading of the table', async () => {
  const page = await open();
  await page.tick('แก้ไข สีของสินค้า');
  await page.save();
  assert.equal(page.result().isOpen, true);
  same(page.focused, []);
  page.result().onClose();
  assert.equal(page.result().isOpen, false);
  same(page.focused, ['สิทธิ์รายเมนู: คลังสินค้า']);
  assert.equal(find(page.draw(), (node) => node.type === 'h2')[0].props.tabIndex, -1);
});

test('a refused save keeps the ticks and can be sent again', async () => {
  const page = await open({ save: () => { throw new Error('ไม่อนุญาต'); } });
  await page.tick('แก้ไข สีของสินค้า');
  await page.save();
  assert.match(page.alert(), /บันทึกไม่สำเร็จ ไม่อนุญาต ค่าที่ติ๊กไว้ยังอยู่/);
  assert.equal(page.box('แก้ไข สีของสินค้า').checked, true);
  assert.equal(page.result().isOpen, false);
  await page.save();
  assert.equal(page.sent.length, 2);
  same(page.saved, []);
  page.button('คืนค่าเดิม').onClick();
  assert.equal(page.alert(), '');
});

test('sending again takes the old refusal away until there is an answer', async () => {
  let refuse;
  const page = await open({ save: () => new Promise((_, reject) => { refuse = () => reject(new Error('ไม่อนุญาต')); }) });
  await page.tick('แก้ไข สีของสินค้า');
  for (const round of [1, 2]) {
    page.loseFocus();
    await page.save();
    assert.equal(page.alert(), '');
    refuse();
    await page.flush();
    await page.flush();
    assert.match(page.alert(), /ไม่อนุญาต/);
    same(page.focused, Array(round).fill('บันทึกสิทธิ์'));
  }
});

test('a refused save returns focus to its button, unless the person has moved on', async () => {
  for (const [lost, expected] of [[true, ['บันทึกสิทธิ์']], [false, []]]) {
    const page = await open({ save: () => { throw new Error('ไม่อนุญาต'); } });
    await page.tick('แก้ไข สีของสินค้า');
    if (lost) page.loseFocus();
    await page.save();
    await page.flush();
    same(page.focused, expected);
  }
});
