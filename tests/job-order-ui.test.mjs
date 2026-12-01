import { test } from 'node:test';
import assert from 'node:assert/strict';
import sourceLoader from './load-source.mjs';

// Job order card helpers (TASK-0323): the size/colour pills split from a job name and the
// target-date label, counted in Bangkok days whatever the device's time zone.
const { splitVariantLabel, getVariantLabel, getDueInfo, bangkokDayKey } = sourceLoader()('src/app/admin/job-orders/board-model.ts');

const job = (status, target_date) => ({ job_order_status: status, target_date });
// 10:00 on 31 Oct 2026 in Bangkok.
const NOW = new Date('2026-10-31T03:00:00Z');

test('splitVariantLabel takes size and colour out of the name', () => {
  assert.deepEqual(
    { ...splitVariantLabel('แก้วเก็บความเย็น Kan 20 ออนซ์ Size:20 ออนซ์ Color:กรมท่า') },
    { name: 'แก้วเก็บความเย็น Kan 20 ออนซ์', size: '20 ออนซ์', color: 'กรมท่า' },
  );
});

test('splitVariantLabel handles only one part, either order and any case', () => {
  assert.deepEqual({ ...splitVariantLabel('กระบอกน้ำ Color:ดำ') }, { name: 'กระบอกน้ำ', color: 'ดำ' });
  assert.deepEqual({ ...splitVariantLabel('แก้ว 40 ออนซ์ Size:40 ออนซ์') }, { name: 'แก้ว 40 ออนซ์', size: '40 ออนซ์' });
  assert.deepEqual({ ...splitVariantLabel('แก้ว color:เทา SIZE:L') }, { name: 'แก้ว', size: 'L', color: 'เทา' });
});

test('splitVariantLabel leaves a plain name alone', () => {
  assert.deepEqual({ ...splitVariantLabel('test') }, { name: 'test' });
  assert.deepEqual({ ...splitVariantLabel('ป้ายชื่อ Sizeใหญ่') }, { name: 'ป้ายชื่อ Sizeใหญ่' });
});

test('splitVariantLabel collapses repeated spaces', () => {
  assert.deepEqual(
    { ...splitVariantLabel('  แก้ว   มีหูจับ   Size :  40   ออนซ์   Color:  เทา เข้ม ') },
    { name: 'แก้ว มีหูจับ', size: '40 ออนซ์', color: 'เทา เข้ม' },
  );
});

test('getVariantLabel prefers the job size and colour, and drops them from the title', () => {
  const label = getVariantLabel({
    job_order_name: 'แก้ว Kan Size:20 ออนซ์ Color:กรมท่า',
    size: { size_id: 1, size_name: '20 oz' },
    color: { color_id: 2, color_name: 'Navy' },
  });
  assert.equal(label.title, 'แก้ว Kan');
  assert.deepEqual([...label.pills], ['20 oz', 'Navy']);
  assert.deepEqual([...getVariantLabel({ job_order_name: 'test' }).pills], []);
  assert.deepEqual([...getVariantLabel({ job_order_name: 'แก้ว Color:ดำ' }).pills], ['ดำ']);
});

test('getDueInfo labels each status', () => {
  assert.deepEqual({ ...getDueInfo(job('completed', '2026-10-16'), NOW) }, { text: 'เสร็จ · 16 ต.ค.', tone: 'success', late: false, days: -15 });
  assert.deepEqual({ ...getDueInfo(job('cancelled', '2026-10-16'), NOW) }, { text: '16 ต.ค.', tone: 'neutral', late: false, days: -15 });
  assert.deepEqual({ ...getDueInfo(job('in_progress', '2026-10-19'), NOW) }, { text: 'เลย 12 วัน · 19 ต.ค.', tone: 'danger', late: true, days: -12 });
  assert.deepEqual({ ...getDueInfo(job('pending', '2026-10-31'), NOW) }, { text: 'ครบวันนี้', tone: 'warning', late: false, days: 0 });
  assert.deepEqual({ ...getDueInfo(job('pending', '2026-11-03'), NOW) }, { text: 'อีก 3 วัน · 3 พ.ย.', tone: 'warning', late: false, days: 3 });
  assert.deepEqual({ ...getDueInfo(job('pending', '2026-11-04'), NOW) }, { text: 'อีก 4 วัน · 4 พ.ย.', tone: 'neutral', late: false, days: 4 });
  assert.deepEqual({ ...getDueInfo(job('pending', null), NOW) }, { text: 'ไม่ระบุวัน', tone: 'neutral', late: false, days: null });
});

test('getDueInfo counts across a month and a year', () => {
  assert.equal(getDueInfo(job('pending', '2026-11-01'), NOW).days, 1);
  const newYearEve = new Date('2026-12-31T05:00:00Z');
  const next = getDueInfo(job('pending', '2027-01-02'), newYearEve);
  assert.equal(next.days, 2);
  // Another year shows its Buddhist-era year.
  assert.equal(next.text, 'อีก 2 วัน · 2 ม.ค. 70');
});

test('getDueInfo counts Bangkok days at 23:30 and 00:30', () => {
  // 23:30 on 30 Oct in Bangkok is still 30 Oct; 00:30 on 31 Oct is already the 31st.
  const lateEvening = new Date('2026-10-30T16:30:00Z');
  const pastMidnight = new Date('2026-10-30T17:30:00Z');
  assert.equal(getDueInfo(job('pending', '2026-10-31'), lateEvening).text, 'อีก 1 วัน · 31 ต.ค.');
  assert.equal(getDueInfo(job('pending', '2026-10-31'), pastMidnight).text, 'ครบวันนี้');
  // A stored timestamp of Bangkok midnight, written as UTC, is that Bangkok day.
  assert.equal(bangkokDayKey('2026-10-30T17:00:00.000Z'), '2026-10-31');
  assert.equal(bangkokDayKey('2026-10-31T00:00:00.000Z'), '2026-10-31');
});

// TASK-0378: the one job menu (M1), the drawer footer (R3), the completion check (S3, S4), the status tabs
// behind "อีก N" (P2) and keeping the jobs on screen current (P5, P9).
const { jobMenuActions, drawerFooterActions, checkCompletion, completionStart, completionToast, splitStatusTabs, inRange, upsertJob, removeJob, hasCardFields, diffJobs, refreshLabel, COMPLETION_MESSAGES } =
  sourceLoader()('src/app/admin/job-orders/job-helpers.ts');

const ROLES = {
  view: { canAdd: false, canEdit: false, canDelete: false },
  add: { canAdd: true, canEdit: false, canDelete: false },
  edit: { canAdd: false, canEdit: true, canDelete: false },
  delete: { canAdd: false, canEdit: false, canDelete: true },
  all: { canAdd: true, canEdit: true, canDelete: true },
};
const plain = (value) => JSON.parse(JSON.stringify(value));

test('jobMenuActions follows the card menu: order, status and rights', () => {
  const menu = (status, role) => plain(jobMenuActions({ job_order_status: status }, ROLES[role]));
  assert.deepEqual(menu('pending', 'all'), ['view', 'start', 'copy', 'edit', 'cancel', 'delete']);
  assert.deepEqual(menu('in_progress', 'all'), ['view', 'finish', 'copy', 'edit', 'cancel', 'delete']);
  assert.deepEqual(menu('completed', 'all'), ['view', 'copy']);
  assert.deepEqual(menu('cancelled', 'all'), ['view', 'copy', 'delete']);
  for (const status of ['pending', 'in_progress', 'completed', 'cancelled']) assert.deepEqual(menu(status, 'view'), ['view']);
  assert.deepEqual(menu('pending', 'add'), ['view', 'copy']);
  assert.deepEqual(menu('pending', 'edit'), ['view', 'start', 'edit', 'cancel']);
  assert.deepEqual(menu('in_progress', 'edit'), ['view', 'finish', 'edit', 'cancel']);
  assert.deepEqual(menu('completed', 'edit'), ['view']);
  assert.deepEqual(menu('pending', 'delete'), ['view', 'delete']);
  assert.deepEqual(menu('completed', 'delete'), ['view']);
  assert.deepEqual(menu('cancelled', 'delete'), ['view', 'delete']);
});

test('drawerFooterActions lays out R3 and keeps to the menu rights', () => {
  const footer = (status, role) => plain(drawerFooterActions({ job_order_status: status }, ROLES[role]));
  assert.deepEqual(footer('pending', 'all'), { primary: 'start', secondary: ['edit', 'copy'], danger: [], more: ['cancel', 'delete'] });
  assert.deepEqual(footer('in_progress', 'all'), { primary: 'finish', secondary: ['edit', 'copy'], danger: ['cancel'], more: [] });
  assert.deepEqual(footer('completed', 'all'), { primary: null, secondary: ['copy'], danger: [], more: [] });
  assert.deepEqual(footer('cancelled', 'all'), { primary: null, secondary: ['copy'], danger: ['delete'], more: [] });
  assert.deepEqual(footer('pending', 'view'), { primary: null, secondary: [], danger: [], more: [] });
  assert.deepEqual(footer('pending', 'delete'), { primary: null, secondary: [], danger: [], more: ['delete'] });
  assert.deepEqual(footer('in_progress', 'add'), { primary: null, secondary: ['copy'], danger: [], more: [] });
});

test('checkCompletion refuses empty, zero, decimals, negatives and damage above made', () => {
  const messages = (made, defect) => plain(checkCompletion(made, defect).messages);
  assert.deepEqual(messages('', '0'), [COMPLETION_MESSAGES.made]);
  assert.deepEqual(messages('0', '0'), [COMPLETION_MESSAGES.made]);
  assert.deepEqual(messages('1.5', '0'), [COMPLETION_MESSAGES.made]);
  assert.deepEqual(messages('-3', '0'), [COMPLETION_MESSAGES.made]);
  assert.deepEqual(messages('1e3', '0'), [COMPLETION_MESSAGES.made]);
  assert.deepEqual(messages('10', ''), [COMPLETION_MESSAGES.defect]);
  assert.deepEqual(messages('10', '-1'), [COMPLETION_MESSAGES.defect]);
  assert.deepEqual(messages('10', '0.5'), [COMPLETION_MESSAGES.defect]);
  assert.deepEqual(messages('5', '6'), [COMPLETION_MESSAGES.defectOverMade]);
  const over = checkCompletion('5', '6');
  assert.equal(over.madeInvalid && over.defectInvalid, true);
  assert.equal(over.values, null);
  assert.deepEqual(plain(checkCompletion(' 98 ', '2').values), { qty: 98, defectQty: 2 });
  assert.deepEqual(plain(checkCompletion('5', '5').values), { qty: 5, defectQty: 5 });
});

test('completionStart fills the ordered quantity and 0, and locks a Custom request job', () => {
  assert.deepEqual(plain(completionStart({ job_order_qty: 40, custom_request: null })), { made: '40', defect: '0', locked: false });
  assert.deepEqual(plain(completionStart({ job_order_qty: 1, custom_request: { code: 'CU1', sale_order_code: 'SO1' } })), { made: '1', defect: '0', locked: true });
  assert.equal(completionStart({ job_order_qty: 0 }).made, '');
  assert.equal(completionToast('JO1', 98, 2), 'ย้าย JO1 ไป ผลิตเสร็จแล้ว · 98 ชิ้น · เสีย 2');
  assert.equal(completionToast('JO1', 1000, 0), 'ย้าย JO1 ไป ผลิตเสร็จแล้ว · 1,000 ชิ้น');
});

test('splitStatusTabs: phones show all with late or the chosen tab, the rest behind อีก 4', () => {
  const split = (input) => plain(splitStatusTabs(input));
  assert.deepEqual(split({ selected: 'all', phone: true }), { shown: ['all', 'late'], hidden: ['pending', 'in_progress', 'completed', 'cancelled'] });
  assert.deepEqual(split({ selected: 'completed', phone: true }), { shown: ['all', 'completed'], hidden: ['late', 'pending', 'in_progress', 'cancelled'] });
  assert.equal(split({ selected: 'late', phone: true }).hidden.length, 4);
});

test('splitStatusTabs: wider screens show what fits and keep the chosen tab in view', () => {
  const widths = [100, 100, 120, 110, 100, 90];
  const split = (selected, available) => plain(splitStatusTabs({ selected, phone: false, widths, available, moreWidth: 80, gap: 4 }));
  // 620 + 5 gaps = 640 fits exactly.
  assert.deepEqual(split('all', 640), { shown: ['all', 'late', 'pending', 'in_progress', 'completed', 'cancelled'], hidden: [] });
  // Room beside "อีก N": 500 - 80 - 4 = 416, three tabs.
  assert.deepEqual(split('all', 500), { shown: ['all', 'late', 'pending'], hidden: ['in_progress', 'completed', 'cancelled'] });
  assert.deepEqual(split('cancelled', 500), { shown: ['all', 'late', 'cancelled'], hidden: ['pending', 'in_progress', 'completed'] });
  // Not measured yet: everything shows.
  assert.equal(splitStatusTabs({ selected: 'all', phone: false }).hidden.length, 0);
});

const J = (id, extra = {}) => ({ job_order_id: id, job_order_code: id, job_order_name: id, job_order_status: 'pending', job_order_type: 'website', target_date: '2026-11-15', employee: null, size: null, color: null, productVariant: null, custom_request: null, ...extra });
const RANGE = { start: '2026-11-01', end: '2026-11-30' };

test('inRange and upsertJob keep the page to the loaded range, undated jobs in every range', () => {
  assert.equal(inRange({ target_date: '2026-11-30' }, RANGE), true);
  assert.equal(inRange({ target_date: '2026-12-01' }, RANGE), false);
  assert.equal(inRange({ target_date: null }, RANGE), true);
  const list = [J('a'), J('b')];
  assert.deepEqual(plain(upsertJob(list, J('b', { job_order_status: 'in_progress' }), RANGE).map((job) => job.job_order_status)), ['pending', 'in_progress']);
  assert.deepEqual(plain(upsertJob(list, J('c'), RANGE).map((job) => job.job_order_id)), ['a', 'b', 'c']);
  assert.deepEqual(plain(upsertJob(list, J('c', { target_date: '2027-01-01' }), RANGE).map((job) => job.job_order_id)), ['a', 'b']);
  assert.deepEqual(plain(upsertJob(list, J('a', { target_date: '2027-01-01' }), RANGE).map((job) => job.job_order_id)), ['b']);
  assert.deepEqual(plain(removeJob(list, 'a').map((job) => job.job_order_id)), ['b']);
  assert.equal(removeJob(list, 'zz'), list);
});

test('hasCardFields accepts only a response carrying what the views read', () => {
  assert.equal(hasCardFields(J('a')), true);
  assert.equal(hasCardFields(undefined), false);
  const withoutRequest = J('a');
  delete withoutRequest.custom_request;
  assert.equal(hasCardFields(withoutRequest), false);
  assert.equal(hasCardFields({ data: J('a') }), false);
});

test('diffJobs and refreshLabel count new, changed and removed jobs', () => {
  const now = [J('a'), J('b')];
  assert.equal(refreshLabel(diffJobs(now, [J('a'), J('b')])), null);
  assert.equal(refreshLabel(diffJobs(now, [J('a'), J('b'), J('c')])), 'มีงานใหม่ 1 งาน · แสดง');
  assert.equal(refreshLabel(diffJobs(now, [J('a', { job_order_status: 'in_progress' }), J('b'), J('c')])), 'มีการเปลี่ยนแปลง 2 งาน · แสดง');
  assert.equal(refreshLabel(diffJobs(now, [J('a')])), 'มีการเปลี่ยนแปลง 1 งาน · แสดง');
});
