import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listOf, openPage } from './list-page-harness.mjs';

const EDIT = 'แก้ไข', PASSWORD = 'ตั้งรหัสผ่านใหม่', DISABLE = 'ปิดใช้งาน', ENABLE = 'เปิดใช้งาน';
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
    [['employee_permissions:edit'], account('me'), null],
    [edit, account('other'), [EDIT]],
    [edit, account('other', off), [EDIT]],
    [both, account('other'), [EDIT, PASSWORD, DISABLE]],
    [both, account('other', off), [EDIT, PASSWORD, ENABLE]],
    // One's own account: always the password, never disable.
    [edit, account('me'), [EDIT, PASSWORD]],
    [both, account('me'), [EDIT, PASSWORD]],
  ]) {
    assert.deepEqual(await labels(rights, row), expected, `${rights} on ${row.employee_id} ${row.employee_disabled_at}`);
  }
});
