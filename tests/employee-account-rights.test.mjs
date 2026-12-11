import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('TASK-0428: the password of another employee, disable and enable show only with the right to edit permissions', () => {
  const page = readFileSync(new URL('../src/app/admin/employees/page.tsx', import.meta.url), 'utf8');
  assert.match(page, /const canAssignLicense = can\('employee_permissions', 'edit'\)/);
  assert.match(page, /const mayControl = isOwn \|\| canAssignLicense;/);
  assert.match(page, /\{mayControl && \(\s*<button[^]*?setEmployeeForPassword\(row\)/);
  assert.match(page, /\) : mayControl \? \(\s*<button[^]*?'เปิดใช้งาน' : 'ปิดใช้งาน'/);
});
