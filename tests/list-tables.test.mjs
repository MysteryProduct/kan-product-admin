import { test } from 'node:test';
import assert from 'node:assert/strict';
import { find, listOf, openPage, settle } from './list-page-harness.mjs';

// TASK-0484: the supplier, employee and permission-group lists.
const same = (actual, expected) => assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected);
const all = (menu) => ['add', 'edit', 'delete', 'view'].map((right) => `${menu}:${right}`);

const PAGES = {
  suppliers: {
    file: 'src/app/admin/suppliers/page.tsx', model: '@/models/supplier', get: 'getSuppliers', remove: 'deleteSupplier',
    rights: all('suppliers'), children: ['./components/insert', './components/update', './components/detail'],
    row: {
      supplier_id: 's1', supplier_code: 'SP00001', supplier_name: 'ไทยสตีล', supplier_contact: 'ฝ่ายขาย', supplier_phone: '02-000-0001',
      supplier_address: 'สมุทรสาคร', tax_id: '0105550000001', is_vat_register: true,
    },
    rename: (row, name) => ({ ...row, supplier_name: name }), query: (page, word) => [page, 10, word, null, 'ASC'],
  },
  employees: {
    file: 'src/app/admin/employees/page.tsx', model: '@/models/employee', get: 'getEmployees',
    rights: [...all('employees'), ...all('employee_permissions')], children: ['./components/employee-form-modal', './components/employee-password-modal'],
    row: {
      employee_id: 'e1', employee_username: 'somchai', employee_firstname: 'สมชาย', employee_lastname: 'ใจดี', employee_email: 'somchai@example.test',
      employee_phone: '0812345678', license_name: 'คลังสินค้า', employee_disabled_at: null,
    },
    rename: (row, name) => ({ ...row, employee_username: name }), query: (page, word) => [page, 10, word],
  },
  license: {
    file: 'src/app/admin/license/page.tsx', model: '@/models/employee-license', get: 'getLicenses', remove: 'deleteLicense',
    rights: [...all('employee_licenses'), ...all('employee_permissions')], children: ['./components/license-form-modal', './components/permission-matrix'],
    row: { license_id: 'l1', license_name: 'คลังสินค้า', employee_count: 2 },
    rename: (row, name) => ({ ...row, license_name: name }), query: (page, word) => [page, 10, word],
  },
};

async function open(name, { rights, reply, methods = {} } = {}) {
  const page = PAGES[name];
  const sent = [];
  const answer = reply ?? (async () => listOf([page.row]));
  const opened = await openPage(page.file, {
    rights: rights ?? page.rights, children: page.children,
    models: { [page.model]: { [page.get]: (...args) => { sent.push(args); return answer(...args); }, ...methods } },
  });
  return { ...opened, sent, row: page.row, last: () => sent.at(-1) };
}
/** A list whose answers are given by hand, the first one already in. */
async function openWaiting(name, methods) {
  const waiting = [];
  const page = await open(name, { methods, reply: () => new Promise((done, fail) => waiting.push({ done, fail })) });
  waiting[0].done(listOf([page.row]));
  await settle();
  await page.flush();
  return { ...page, waiting };
}
const press = (nameCell) => find(nameCell, (node) => node.type === 'button')[0].props.onClick();

test('every fact of a row is still in it, and a missing one reads "-"', async () => {
  const suppliers = await open('suppliers');
  same(suppliers.table().columns.map((column) => column.label), ['ผู้จัดจำหน่าย', 'ติดต่อ', 'เลขผู้เสียภาษี']);
  same(suppliers.table().columns.map((column) => column.sortable), [true, true, true]);
  same(suppliers.cells(suppliers.row), ['ไทยสตีลSP00001\u00a0· สมุทรสาคร', 'ฝ่ายขาย02-000-0001', '0105550000001จด VAT']);
  same(suppliers.cells({ supplier_name: 'ก' }), ['ก-\u00a0· -', '--', '--']);
  const address = 'ถนนยาว'.repeat(60);
  assert.ok(suppliers.cells({ ...suppliers.row, supplier_address: address })[0].endsWith(address), 'a long address is not cut');

  const employees = await open('employees');
  same(employees.table().columns.map((column) => column.label), ['พนักงาน', 'เบอร์โทร', 'กลุ่มสิทธิ์', 'สถานะ']);
  same(employees.cells(employees.row), ['somchaiสมชาย ใจดีsomchai@example.test', '0812345678', 'คลังสินค้า', 'ใช้งาน']);
  same(employees.cells({ employee_id: 'me', employee_username: 'ก', employee_firstname: 'ข', employee_lastname: 'ค', employee_disabled_at: '2026-12-01' }),
    ['กคุณข ค-', '-', '-', 'ปิดใช้งาน']);

  const license = await open('license');
  same(license.table().columns.map((column) => column.label), ['กลุ่มสิทธิ์', 'พนักงาน']);
  same(license.cells(license.row), ['คลังสินค้า', '2 คน']);
  same(license.cells({ license_id: 'mine', license_name: 'ก' }), ['กของคุณ', '0 คน']);
});

for (const name of Object.keys(PAGES)) {
  const { query, rename } = PAGES[name];

  test(`${name}: search, page and clear are asked for as before`, async () => {
    const page = await open(name);
    same(page.last(), query(1, ''));
    page.table().onPageChange(2);
    await page.flush();
    same(page.last(), query(2, ''));
    page.type(' ไทย ');
    page.button('ค้นหา').onClick();
    await page.flush();
    same(page.last(), query(1, 'ไทย'));
    same(page.table().activeFilters, ['ค้นหา: ไทย']);
    page.table().onClearFilters();
    await page.flush();
    same(page.last(), query(1, ''));
    same(page.table().activeFilters, []);
    // The clear button inside the empty state leaves with it.
    same(page.focused, ['list']);
    assert.equal(page.sent.length, 4);
  });

  test(`${name}: a failed load keeps the page, says so and can be tried again`, async () => {
    let fail = true;
    const page = await open(name, { reply: async () => { if (fail) throw new Error('ระบบขัดข้อง'); return listOf([PAGES[name].row]); } });
    assert.ok(page.button('ค้นหา'), 'the page is still there');
    assert.equal(page.hidden(), true, 'the empty table must not read "ไม่พบข้อมูล"');
    assert.match(page.failure().message, /ระบบขัดข้อง/);
    fail = false;
    page.failure().retry();
    same(page.focused, ['list']);
    assert.equal(page.table().loading, true, 'rows are drawn as loading, not as none');
    await page.flush();
    same([page.hidden(), page.failure(), page.table().data.length], [false, null, 1]);
    // A later failure keeps the rows already on screen.
    fail = true;
    page.table().onPageChange(2);
    await page.flush();
    same([page.hidden(), page.table().data.length], [false, 1]);
    assert.match(page.failure().message, /ระบบขัดข้อง/);
  });

  for (const late of ['answer', 'failure']) {
    test(`${name}: a late ${late} to an older search does not replace the newest result`, async () => {
      const page = await openWaiting(name);
      for (const word of ['ก', 'ข']) {
        page.type(word);
        page.button('ค้นหา').onClick();
        await page.flush();
      }
      const [, older, newer] = page.waiting;
      const newest = [rename(page.row, 'ใหม่')];
      const loading = () => page.all('LoadingSkeleton').length;
      if (late === 'answer') {
        newer.done(listOf(newest));
        await settle();
        older.done(listOf([rename(page.row, 'เก่า')]));
      } else {
        older.fail(new Error('ช้า'));
        await settle();
        assert.equal(loading(), 1, 'the newest request is still on its way');
        newer.done(listOf(newest));
      }
      await settle();
      same([page.table().data, page.failure(), loading()], [newest, null, 0]);
    });
  }
}

for (const name of ['suppliers', 'license']) {
  const { remove } = PAGES[name];

  test(`${name}: cancelling keeps the row, and a refused delete is told at once without a new list`, async () => {
    const removed = [];
    const page = await open(name, { methods: { [remove]: async (id) => { removed.push(id); throw new Error('ถูกใช้งานอยู่'); } } });
    page.press(page.row, 'ลบ');
    page.confirm().onCancel();
    same([page.confirm() ?? null, removed], [null, []]);
    page.press(page.row, 'ลบ');
    await page.confirm().onConfirm();
    await settle();
    const { isOpen, status, message } = page.result();
    same([isOpen, status, message, removed.length, page.sent.length, page.table().data.length], [true, 'error', 'ถูกใช้งานอยู่', 1, 1, 1]);
    // The row and its button are still there to take focus back.
    page.result().onClose();
    same(page.focused, []);
  });

  for (const outcome of ['answered', 'failed']) {
    test(`${name}: a delete is told as done only after the list has ${outcome}`, async () => {
      const page = await openWaiting(name, { [remove]: async () => {} });
      page.press(page.row, 'ลบ');
      await page.confirm().onConfirm();
      await settle();
      await page.flush();
      // The deleted row is still drawn here, so closing the report now would lose focus with it.
      same([page.table().data.length, page.result().isOpen], [1, false]);
      if (outcome === 'answered') page.waiting[1].done(listOf([]));
      else page.waiting[1].fail(new Error('ระบบขัดข้อง'));
      await settle();
      same([page.result().isOpen, page.result().status], [true, 'success']);
      page.result().onClose();
      same(page.focused, ['list']);
    });
  }

  test(`${name}: a search made while a row is being deleted is kept by the reload after it`, async () => {
    let deleted;
    const page = await open(name, { methods: { [remove]: () => new Promise((done) => { deleted = done; }) } });
    page.press(page.row, 'ลบ');
    void page.confirm().onConfirm();
    page.type('ไทย');
    page.button('ค้นหา').onClick();
    await page.flush();
    deleted();
    await settle();
    await page.flush();
    same(page.sent.map((args) => args[2]), ['', 'ไทย', 'ไทย']);
  });

  test(`${name}: deleting the only row of a page asks once for the page before it, unless another was opened meanwhile`, async () => {
    let deleted;
    const page = await open(name, { methods: { [remove]: () => new Promise((done) => { deleted = done; }) } });
    const removeAnd = async (meanwhile) => {
      page.press(page.row, 'ลบ');
      void page.confirm().onConfirm();
      if (meanwhile) { page.table().onPageChange(meanwhile); await page.flush(); }
      deleted();
      await settle();
      await page.flush();
    };
    page.table().onPageChange(3);
    await page.flush();
    await removeAnd();
    same(page.sent.map((args) => args[0]), [1, 3, 2]);
    await removeAnd(5);
    same(page.sent.map((args) => args[0]), [1, 3, 2, 5, 5]);
    page.table().onPageChange(1);
    await page.flush();
    await removeAnd();
    same(page.sent.slice(5).map((args) => args[0]), [1, 1]);
  });
}

test('suppliers: the total is not told as 0 while it is unknown', async () => {
  const total = (page) => find(page.draw(), (node) => node.type === 'p' && /text-3xl/.test(node.props.className))[0].props.children;
  assert.equal(total(await open('suppliers', { reply: async () => { throw new Error('ระบบขัดข้อง'); } })), '-');
  assert.equal(total(await open('suppliers', { reply: async () => listOf([]) })), 0);
});

test('suppliers: the three sorts are asked for, from page 1', async () => {
  const page = await open('suppliers');
  for (const [key, direction] of [['supplier_name', 'ASC'], ['supplier_contact', 'DESC'], ['tax_id', 'ASC']]) {
    page.table().onPageChange(2);
    await page.flush();
    page.table().onSortChange({ key, direction });
    await page.flush();
    same(page.last(), [1, 10, '', key, direction]);
  }
  page.table().onSortChange(null);
  await page.flush();
  same(page.last(), [1, 10, '', null, 'ASC']);
});

test('suppliers: each right adds its own command, and each opens its own dialog', async () => {
  for (const [rights, labels] of [
    [[], ['ดูรายละเอียด']],
    [['edit'], ['ดูรายละเอียด', 'แก้ไข']],
    [['delete'], ['ดูรายละเอียด', 'ลบ']],
    [['edit', 'delete'], ['ดูรายละเอียด', 'แก้ไข', 'ลบ']],
  ]) {
    const page = await open('suppliers', { rights: rights.map((right) => `suppliers:${right}`) });
    same(page.menu(page.row).map((item) => item.label), labels);
    assert.equal(page.button('เพิ่มผู้จัดจำหน่าย'), undefined);
  }
  const page = await open('suppliers');
  page.press(page.row, 'ดูรายละเอียด');
  assert.equal(page.one('detail').isOpen, true);
  page.one('detail').onClose();
  press(page.nameCell(page.row));
  assert.equal(page.one('detail').isOpen, true);
  page.one('detail').onClose();
  page.press(page.row, 'แก้ไข');
  assert.equal(page.one('update').isOpen, true);
  page.one('update').onUpdate();
  await page.flush();
  page.button('เพิ่มผู้จัดจำหน่าย').onClick();
  page.one('insert').onSuccess();
  await page.flush();
  assert.equal(page.sent.length, 3, 'edit and add ask for the list again');
});

test('employees: disable asks first, enable does not, and a refusal is told', async () => {
  const calls = [];
  let refuse = false;
  const page = await open('employees', { methods: { setDisabled: async (...args) => { calls.push(args); if (refuse) throw new Error('ไม่อนุญาต'); } } });
  page.press(page.row, 'ปิดใช้งาน');
  same(calls, []);
  page.confirm().onCancel();
  page.press(page.row, 'ปิดใช้งาน');
  page.confirm().onConfirm();
  await settle();
  await page.flush();
  same([calls, page.result().status, page.sent.length], [[['e1', true]], 'success', 2]);
  page.press({ ...page.row, employee_disabled_at: '2026-12-01' }, 'เปิดใช้งาน');
  await settle();
  await page.flush();
  same([calls.at(-1), page.sent.length], [['e1', false], 3]);
  refuse = true;
  page.press({ ...page.row, employee_disabled_at: '2026-12-01' }, 'เปิดใช้งาน');
  await settle();
  await page.flush();
  same([page.result().status, page.result().message, page.sent.length], ['error', 'ไม่อนุญาต', 3]);
});

test('employees: a new password signs out only one\'s own account', async () => {
  const page = await open('employees');
  page.press(page.row, 'ตั้งรหัสผ่านใหม่');
  same([page.one('employee-password-modal').isOpen, page.one('employee-password-modal').isOwn], [true, false]);
  page.one('employee-password-modal').onSaved(page.row);
  same(page.loggedOut, []);
  page.one('employee-password-modal').onSaved({ ...page.row, employee_id: 'me' });
  same(page.loggedOut, [1]);
  page.press(page.row, 'แก้ไข');
  const edit = page.all('employee-form-modal').find((node) => node.props.employee);
  same([edit.props.isOpen, edit.props.employee.employee_id], [true, 'e1']);
});

test('license: each right adds its own command, and no right leaves no menu', async () => {
  const VIEW = 'ดูสิทธิ์รายเมนู';
  for (const [rights, labels] of [
    [[], null],
    [['employee_permissions:view'], [VIEW]],
    [['employee_licenses:edit'], ['แก้ชื่อ']],
    [['employee_licenses:delete'], ['ลบ']],
    [['employee_permissions:view', 'employee_licenses:edit', 'employee_licenses:delete'], [VIEW, 'แก้ชื่อ', 'ลบ']],
  ]) {
    const page = await open('license', { rights });
    same(page.menu(page.row)?.map((item) => item.label) ?? null, labels);
    // Without the right to view permissions the name is text, not a button.
    assert.equal(find(page.nameCell(page.row), (node) => node.type === 'button').length, labels?.includes(VIEW) ? 1 : 0);
  }
});

test('license: another group opened over unsaved permissions asks first, from the name and from the menu', async () => {
  const page = await open('license');
  const other = { license_id: 'l2', license_name: 'บัญชี', employee_count: 0 };
  const shown = () => page.one('permission-matrix').license.license_id;
  page.press(page.row, 'ดูสิทธิ์รายเมนู');
  assert.equal(shown(), 'l1');
  for (const openOther of [() => page.press(other, 'ดูสิทธิ์รายเมนู'), () => press(page.nameCell(other))]) {
    page.one('permission-matrix').onDirtyChange(true);
    openOther();
    assert.equal(shown(), 'l1');
    page.confirm().onCancel();
    assert.equal(shown(), 'l1');
  }
  page.press(other, 'ดูสิทธิ์รายเมนู');
  page.confirm().onConfirm();
  assert.equal(shown(), 'l2');
});

const SAVE = {
  suppliers: async (page) => {
    page.press(page.row, 'แก้ไข');
    page.one('update').onUpdate();
    page.one('update').onClose();
  },
  employees: async (page) => {
    page.press(page.row, 'แก้ไข');
    page.all('employee-form-modal').find((node) => node.props.employee).props.onSaved('somchai');
  },
  license: async (page) => {
    page.press(page.row, 'แก้ชื่อ');
    page.one('license-form-modal').onSaved({ ...page.row, license_name: 'ใหม่' });
  },
};

for (const [name, save] of Object.entries(SAVE)) {
  test(`${name}: an edit asks for the list again, and focus goes to the list only if its row left`, async () => {
    for (const left of [false, true]) {
      const page = await openWaiting(name);
      await save(page);
      await page.flush();
      assert.equal(page.sent.length, 2);
      page.waiting[1].done(listOf(left ? [] : [page.row]));
      await settle();
      if (left) page.loseFocus();
      await page.flush();
      if (page.result().isOpen) {
        same([page.result().status, page.focused], ['success', []]);
        page.result().onClose();
        await page.flush();
      }
      same(page.focused, left ? ['list'] : []);
    }
  });
}

// Each opens a dialog of the row and closes it again.
const REOPEN = {
  suppliers: [['ดูรายละเอียด', (page) => page.one('detail').onClose()], ['แก้ไข', (page) => page.one('update').onClose()], ['ลบ', (page) => page.confirm().onCancel()]],
  employees: [
    ['แก้ไข', (page) => page.all('employee-form-modal').find((node) => node.props.employee).props.onClose()],
    ['ตั้งรหัสผ่านใหม่', (page) => page.one('employee-password-modal').onClose()],
    ['ปิดใช้งาน', (page) => page.confirm().onCancel()],
  ],
  license: [['แก้ชื่อ', (page) => page.one('license-form-modal').onClose()], ['ลบ', (page) => page.confirm().onCancel()]],
};

for (const [name, dialogs] of Object.entries(REOPEN)) {
  test(`${name}: told of the edit before the list answers, focus still ends on the list, once, after any dialog opened meanwhile`, async () => {
    for (const [label, close] of [[null], ...dialogs]) {
      const page = await openWaiting(name);
      await SAVE[name](page);
      await page.flush();
      if (page.result().isOpen) page.result().onClose();
      await page.flush();
      if (label) page.press(page.row, label);
      await page.flush();
      page.loseFocus();
      await page.flush();
      same(page.focused, [], `${label}: the list has not answered`);
      page.waiting[1].done(listOf([]));
      await settle();
      await page.flush();
      if (label) {
        same(page.focused, [], `${label}: the open dialog keeps focus`);
        close(page);
        await page.flush();
      }
      same(page.focused, ['list'], String(label));
      // Only a command moves focus; a later page does not.
      page.table().onPageChange(2);
      await page.flush();
      page.waiting[2].done(listOf([page.row]));
      await settle();
      await page.flush();
      same(page.focused, ['list'], `${label}: a later page`);
    }
  });
}

test('license: the question about unsaved permissions keeps focus as well', async () => {
  const page = await openWaiting('license');
  page.press(page.row, 'ดูสิทธิ์รายเมนู');
  page.one('permission-matrix').onDirtyChange(true);
  await SAVE.license(page);
  await page.flush();
  page.result().onClose();
  page.press({ license_id: 'l2', license_name: 'บัญชี' }, 'ดูสิทธิ์รายเมนู');
  page.loseFocus();
  page.waiting[1].done(listOf([]));
  await settle();
  await page.flush();
  same(page.focused, []);
  page.confirm().onCancel();
  await page.flush();
  same(page.focused, ['list']);
});

test('focus on nothing is left alone when the list loads by itself', async () => {
  const page = await open('employees');
  page.loseFocus();
  page.table().onPageChange(2);
  await page.flush();
  await page.flush();
  same(page.focused, []);
});

test('employees: a new one is shown from page 1, and only with the right to add', async () => {
  const page = await open('employees');
  page.table().onPageChange(2);
  await page.flush();
  page.button('เพิ่มพนักงาน').onClick();
  page.all('employee-form-modal').find((node) => !('employee' in node.props)).props.onSaved('ใหม่');
  await page.flush();
  same(page.last(), [1, 10, '']);
  const forms = async (rights) => {
    const other = await open('employees', { rights });
    return [Boolean(other.button('เพิ่มพนักงาน')), other.all('employee-form-modal').map((node) => 'employee' in node.props)];
  };
  same(await forms(['employees:edit']), [false, [true]]);
  same(await forms(['employees:add']), [false, []]);
  same(await forms(['employees:add', 'employee_permissions:edit']), [true, [false]]);
});

test('employees: the edit form is told whose account it is', async () => {
  const page = await open('employees');
  const isOwn = () => page.all('employee-form-modal').find((node) => node.props.employee).props.isOwn;
  page.press(page.row, 'แก้ไข');
  assert.equal(isOwn(), false);
  page.press({ ...page.row, employee_id: 'me' }, 'แก้ไข');
  assert.equal(isOwn(), true);
});

test('license: a new group is opened at once, but not over unsaved permissions; a deleted one is closed', async () => {
  const page = await open('license', { methods: { deleteLicense: async () => {} } });
  const shown = () => page.all('permission-matrix')[0]?.props.license.license_id ?? null;
  const add = async (license_id) => {
    page.button('สร้างกลุ่มสิทธิ์').onClick();
    page.one('license-form-modal').onSaved({ license_id, license_name: license_id });
    await page.flush();
  };
  await add('n1');
  same([shown(), page.sent.length], ['n1', 2]);
  page.one('permission-matrix').onDirtyChange(true);
  await add('n2');
  same([shown(), page.sent.length], ['n1', 3]);
  page.press({ license_id: 'n1', license_name: 'n1' }, 'ลบ');
  await page.confirm().onConfirm();
  await settle();
  assert.equal(shown(), null);
});

for (const name of Object.keys(PAGES)) {
  test(`${name}: Enter in the search box searches`, async () => {
    const page = await open(name);
    page.type('ไทย');
    find(page.draw(), (node) => node.type === 'input')[0].props.onKeyDown({ key: 'Enter', preventDefault() {} });
    await page.flush();
    same(page.last(), PAGES[name].query(1, 'ไทย'));
  });
}

test('suppliers: paging and sorting wait while a list is on its way', async () => {
  const page = await openWaiting('suppliers');
  assert.equal(page.table().disabled, false);
  page.table().onPageChange(2);
  await page.flush();
  assert.equal(page.table().disabled, true);
});
