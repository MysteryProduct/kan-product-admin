import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listOf, openPage, settle } from './list-page-harness.mjs';

const EDIT = 'แก้ไข', PASSWORD = 'ตั้งรหัสผ่านใหม่', DISABLE = 'ปิดใช้งาน', ENABLE = 'เปิดใช้งาน', RESET = 'รีเซ็ตยืนยันตัวตนสองขั้น';
const account = (employee_id, employee_disabled_at = null) => ({ employee_id, employee_username: employee_id, employee_disabled_at });

test('TASK-0428: the password of another employee, disable and enable show only with the right to edit permissions', async () => {
  const labels = async (rights, row) => {
    const page = await openPage('src/app/admin/employees/page.tsx', {
      rights,
      models: { '@/models/employee': { getEmployees: async () => listOf([row]) } },
      children: ['./components/employee-form-modal', './components/employee-password-modal'],
    });
    // Copied out of the page's own realm, so arrays compare as equal.
    const items = page.menu(row);
    return items && Array.from(items, (item) => item.label);
  };
  const edit = ['employees:edit'], both = [...edit, 'employee_permissions:edit'];
  const off = '2026-12-01T00:00:00Z';
  for (const [rights, row, expected] of [
    [[], account('other'), null],
    // The reset needs this right alone, as in the API (TASK-0466).
    [['employee_permissions:edit'], account('me'), []],
    [['employee_permissions:edit'], account('other'), [RESET]],
    [edit, account('other'), [EDIT]],
    [edit, account('other', off), [EDIT]],
    [both, account('other'), [EDIT, PASSWORD, RESET, DISABLE]],
    [both, account('other', off), [EDIT, PASSWORD, ENABLE, RESET]],
    // One's own account: always the password, never disable or reset (TASK-0466).
    [edit, account('me'), [EDIT, PASSWORD]],
    [both, account('me'), [EDIT, PASSWORD]],
  ]) {
    assert.deepEqual(await labels(rights, row), expected, `${rights} on ${row.employee_id} ${row.employee_disabled_at}`);
  }
});

test('TASK-0466: a reset names the employee, stays open with the reason when it fails, and says so when it is done', async () => {
  const calls = [];
  let refuse = true;
  const page = await openPage('src/app/admin/employees/page.tsx', {
    rights: ['employees:edit', 'employee_permissions:edit'],
    models: {
      '@/models/employee': {
        getEmployees: async () => listOf([account('other')]),
        resetSecondFactor: async (id) => {
          calls.push(id);
          if (refuse) throw new Error('เชื่อมต่อไม่ได้');
        },
      },
    },
    children: ['./components/employee-form-modal', './components/employee-password-modal'],
  });
  page.press(account('other'), RESET);
  assert.match(page.confirm().message, /^other จะออกจากระบบทุกเครื่อง/);
  assert.deepEqual(calls, []);

  page.confirm().onConfirm();
  assert.equal(page.confirm().busy, true);
  await settle();
  assert.equal(page.confirm().error, 'เชื่อมต่อไม่ได้');
  assert.equal(page.confirm().busy, false);

  // Opened again, the old reason is gone.
  page.confirm().onCancel();
  page.press(account('other'), RESET);
  assert.equal(page.confirm().error, null);

  refuse = false;
  page.confirm().onConfirm();
  await settle();
  assert.equal(page.confirm(), undefined);
  assert.equal(page.result().status, 'success');
  assert.equal(page.result().message, 'รีเซ็ตยืนยันตัวตนสองขั้นของ other แล้ว');
  assert.deepEqual(calls, ['other', 'other']);
});
