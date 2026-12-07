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

// Board columns, fading and the card quantity (TASK-0379 B2–B5, C2, B1).
const {
  BOARD_LAYOUT_START, colStartFor, mediumColumns, layoutAfterTab, toggleCancelledColumn,
  columnDimmed, cardDimmed, columnPieces, cardQuantity, completionHoldsRefresh, dropsCardCompletion, columnShown, cardDrawn,
} = sourceLoader()('src/app/admin/job-orders/board-model.ts');

test('mediumColumns shows two columns from the start and keeps the window inside the four', () => {
  assert.deepEqual(plain(mediumColumns(0)), ['pending', 'in_progress']);
  assert.deepEqual(plain(mediumColumns(1)), ['in_progress', 'completed']);
  assert.deepEqual(plain(mediumColumns(2)), ['completed', 'cancelled']);
  assert.deepEqual(plain(mediumColumns(3)), ['completed', 'cancelled']);
  assert.deepEqual(plain(mediumColumns(-1)), ['pending', 'in_progress']);
});

test('colStartFor moves the Medium window as little as it can to show a column', () => {
  assert.equal(colStartFor('pending', 0), 0);
  assert.equal(colStartFor('in_progress', 0), 0);
  assert.equal(colStartFor('completed', 0), 1);
  assert.equal(colStartFor('cancelled', 0), 2);
  assert.equal(colStartFor('in_progress', 2), 1);
  assert.equal(colStartFor('pending', 2), 0);
  assert.equal(colStartFor('completed', 1), 1);
});

test('layoutAfterTab: a status tab brings its column into view, opens cancelled; all and late change nothing', () => {
  const start = BOARD_LAYOUT_START;
  assert.deepEqual(plain(layoutAfterTab(start, 'completed')), { showCancelled: false, colStart: 1, mobileCol: 'completed' });
  assert.deepEqual(plain(layoutAfterTab(start, 'cancelled')), { showCancelled: true, colStart: 2, mobileCol: 'cancelled' });
  const opened = { showCancelled: true, colStart: 2, mobileCol: 'cancelled' };
  assert.deepEqual(plain(layoutAfterTab(opened, 'pending')), { showCancelled: true, colStart: 0, mobileCol: 'pending' });
  assert.equal(layoutAfterTab(start, 'all'), start);
  assert.equal(layoutAfterTab(start, 'late'), start);
});

test('toggleCancelledColumn opens and folds; folding on the cancelled tab goes back to ทั้งหมด', () => {
  const open = toggleCancelledColumn(BOARD_LAYOUT_START, 'all');
  assert.equal(open.layout.showCancelled, true);
  assert.equal(open.tab, 'all');
  const shown = { ...BOARD_LAYOUT_START, showCancelled: true };
  assert.deepEqual(plain(toggleCancelledColumn(shown, 'cancelled')), { layout: { ...BOARD_LAYOUT_START, showCancelled: false }, tab: 'all' });
  assert.equal(toggleCancelledColumn(shown, 'late').tab, 'late');
  assert.equal(toggleCancelledColumn(shown, 'pending').tab, 'pending');
});

test('columnDimmed fades the other columns only for a status tab; cardDimmed fades on-time cards under เลยกำหนด', () => {
  assert.equal(columnDimmed('all', 'pending'), false);
  assert.equal(columnDimmed('late', 'pending'), false);
  assert.equal(columnDimmed('pending', 'pending'), false);
  assert.equal(columnDimmed('pending', 'in_progress'), true);
  assert.equal(columnDimmed('cancelled', 'completed'), true);
  assert.equal(cardDimmed('late', false), true);
  assert.equal(cardDimmed('late', true), false);
  assert.equal(cardDimmed('pending', false), false);
  assert.equal(cardDimmed('all', false), false);
});

test('columnPieces sums the pieces the cards show; cardQuantity follows TASK-0378 Q7', () => {
  assert.equal(columnPieces([{ job_order_qty: 120 }, { job_order_qty: 40 }, { job_order_qty: undefined }]), 160);
  assert.equal(columnPieces([]), 0);
  assert.equal(cardQuantity({ job_order_status: 'pending', job_order_qty: 1200 }), '1,200 ชิ้น');
  assert.equal(cardQuantity({ job_order_status: 'completed', job_order_qty: 98, job_order_defect_qty: 2 }), '98 ชิ้น · เสีย 2');
  assert.equal(cardQuantity({ job_order_status: 'completed', job_order_qty: 80, job_order_defect_qty: 0 }), '80 ชิ้น');
  assert.equal(cardQuantity({ job_order_status: 'in_progress', job_order_qty: 30, job_order_defect_qty: 3 }), '30 ชิ้น');
});

test('completionHoldsRefresh: only a block on screen or saving holds the refresh; a card block goes once its card is not drawn (P9)', () => {
  const spot = (busy, inDrawer, cardShown) => ({ busy, inDrawer, cardShown });
  assert.equal(completionHoldsRefresh(null), false);
  assert.equal(completionHoldsRefresh(spot(false, false, false)), false);
  assert.equal(completionHoldsRefresh(spot(false, false, true)), true);
  assert.equal(completionHoldsRefresh(spot(false, true, false)), true);
  assert.equal(completionHoldsRefresh(spot(true, false, false)), true);
  assert.equal(dropsCardCompletion(null), false);
  assert.equal(dropsCardCompletion(spot(false, false, false)), true);
  assert.equal(dropsCardCompletion(spot(false, false, true)), false);
  assert.equal(dropsCardCompletion(spot(true, false, false)), false);
  assert.equal(dropsCardCompletion(spot(false, true, false)), false);
});

test('columnShown follows the CSS column rules per size; cardDrawn needs a shown column and a loaded card', () => {
  const start = BOARD_LAYOUT_START;
  assert.equal(columnShown(start, 'completed', 'lg'), true);
  assert.equal(columnShown(start, 'cancelled', 'lg'), false);
  assert.equal(columnShown({ ...start, showCancelled: true }, 'cancelled', 'lg'), true);
  assert.equal(columnShown(start, 'in_progress', 'md'), true);
  assert.equal(columnShown(start, 'completed', 'md'), false);
  assert.equal(columnShown({ ...start, colStart: 1 }, 'completed', 'md'), true);
  assert.equal(columnShown(start, 'pending', 'sm'), true);
  assert.equal(columnShown(start, 'in_progress', 'sm'), false);
  const ids = (n) => Array.from({ length: n }, (_, i) => ({ job_order_id: `j${i}` }));
  const grouped = { in_progress: ids(11) };
  const visible = { pending: 8, in_progress: 8, completed: 8, cancelled: 8 };
  assert.equal(cardDrawn(grouped, visible, start, 'lg', 'j2'), true);
  assert.equal(cardDrawn(grouped, visible, start, 'lg', 'j9'), false);
  assert.equal(cardDrawn(grouped, { ...visible, in_progress: 16 }, start, 'lg', 'j9'), true);
  assert.equal(cardDrawn(grouped, visible, start, 'sm', 'j2'), false);
  assert.equal(cardDrawn(grouped, visible, { ...start, mobileCol: 'in_progress' }, 'sm', 'j2'), true);
  assert.equal(cardDrawn(grouped, visible, start, 'lg', 'missing'), false);
});

// List view (TASK-0380): the status groups and the text of a row. The components it renders are not under test here.
const { listGroups, listRowText } = sourceLoader({
  './job-card': { NextStepButton: () => null },
  './job-menu': { jobMenuItems: () => [] },
  '@/components/RowMenu': { default: () => null },
  '@/components/StatusBadge': { default: () => null },
})('src/app/admin/job-orders/components/list-view.tsx');

test('listGroups: ทั้งหมด keeps all four groups, empty ones too; another tab keeps only groups with jobs (L1)', () => {
  const jobs = [
    { job_order_id: 'a', job_order_status: 'pending' },
    { job_order_id: 'b', job_order_status: 'in_progress' },
    { job_order_id: 'c', job_order_status: 'pending' },
  ];
  const shape = (groups) => plain(groups).map((group) => [group.column.key, group.jobs.map((job) => job.job_order_id).join('')]);
  assert.deepEqual(shape(listGroups(jobs, 'all')), [['pending', 'ac'], ['in_progress', 'b'], ['completed', ''], ['cancelled', '']]);
  assert.deepEqual(shape(listGroups(jobs.filter((job) => job.job_order_status === 'pending'), 'pending')), [['pending', 'ac']]);
  assert.deepEqual(shape(listGroups([jobs[1]], 'late')), [['in_progress', 'b']]);
  assert.deepEqual(shape(listGroups([], 'cancelled')), []);
});

test('listRowText: meta line, the Medium extras, unassigned and the Q7 quantity (L2–L4)', () => {
  const row = (job) => plain(listRowText({ job_order_code: 'JO1', job_order_name: 'แก้ว Size:20 ออนซ์ Color:ดำ', job_order_type: 'custom', job_order_qty: 98, ...job }));
  const custom = row({ job_order_status: 'pending', custom_request: { code: 'CU1', sale_order_code: 'SO1' }, employee: { employee_id: 'e', employee_firstname: 'วรรณา', employee_lastname: 'ศรีสุข' } });
  assert.equal(custom.title, 'แก้ว');
  assert.deepEqual(custom.meta, ['JO1', 'CU1', 'SO1', '20 ออนซ์', 'ดำ']);
  assert.deepEqual(custom.extra, ['Custom', 'วรรณา ศรีสุข']);
  assert.equal(custom.assigned, true);
  assert.equal(custom.qtyMain, '98 ชิ้น');
  assert.equal(custom.qtySub, null);
  const done = row({ job_order_status: 'completed', job_order_defect_qty: 2, job_order_type: 'website' });
  assert.deepEqual(done.meta, ['JO1', '20 ออนซ์', 'ดำ']);
  assert.deepEqual(done.extra, ['Website', 'ยังไม่มอบหมาย']);
  assert.equal(done.who, 'ยังไม่มอบหมาย');
  assert.equal(done.assigned, false);
  assert.equal(done.qtySub, 'เสีย 2');
  // The phone card reads the two parts on one line, as the board card's Q7 quantity.
  assert.equal(`${done.qtyMain} · ${done.qtySub}`, cardQuantity({ job_order_status: 'completed', job_order_qty: 98, job_order_defect_qty: 2 }));
  assert.equal(row({ job_order_status: 'completed', job_order_defect_qty: 0 }).qtySub, null);
  assert.equal(row({ job_order_status: 'in_progress', job_order_defect_qty: 3 }).qtySub, null);
});

// TASK-0381: the calendar's day cells and the day in the drawer. 10:00 on Monday 30 Nov 2026 in Bangkok; 1 Nov 2026 is a Sunday.
const { calendarGridRange, buildCalendarCells } = sourceLoader()('src/app/admin/job-orders/board-model.ts');
const { dayCellLabel, dayTitle, daySummary, dayBackLabel, dayRowMeta, jobsOfDay, lateFirst, unfinishedJobs, dayTone } = sourceLoader({
  './job-card': { NextStepButton: () => null },
  './job-menu': { jobMenuItems: () => [] },
  '@/components/RowMenu': { default: () => null },
})('src/app/admin/job-orders/components/calendar-view.tsx');
const CAL_NOW = new Date('2026-11-30T03:00:00Z');
const calJob = (id, status, target_date, qty = 10, extra = {}) => ({ job_order_id: id, job_order_code: `JO${id}`, job_order_name: `งาน ${id}`, job_order_status: status, target_date, job_order_qty: qty, ...extra });

test('dayCellLabel reads weekday, day, month, year, today, the other month, the count and the overdue jobs (K2)', () => {
  const today = [calJob('a', 'pending', '2026-11-30'), calJob('b', 'in_progress', '2026-11-30')];
  assert.equal(dayCellLabel('2026-11-30', '2026-11', '2026-11-30', today, CAL_NOW), 'วันจันทร์ 30 พฤศจิกายน 2569 วันนี้ มี 2 งาน');
  assert.equal(dayCellLabel('2026-11-02', '2026-11', '2026-11-30', [calJob('c', 'completed', '2026-11-02')], CAL_NOW), 'วันจันทร์ 2 พฤศจิกายน 2569 มี 1 งาน');
  const late = [calJob('d', 'pending', '2026-11-28'), calJob('e', 'completed', '2026-11-28'), calJob('f', 'in_progress', '2026-11-28'), calJob('g', 'cancelled', '2026-11-28'), calJob('h', 'pending', '2026-11-28')];
  assert.equal(dayCellLabel('2026-11-28', '2026-11', '2026-11-30', late, CAL_NOW), 'วันเสาร์ 28 พฤศจิกายน 2569 มี 5 งาน เลยกำหนด 3 งาน');
  assert.equal(dayCellLabel('2026-12-01', '2026-11', '2026-11-30', [], CAL_NOW), 'วันอังคาร 1 ธันวาคม 2569 (เดือนถัดไป) ไม่มีงาน');
  assert.equal(dayCellLabel('2026-12-03', '2026-11', '2026-11-30', [calJob('i', 'pending', '2026-12-03')], CAL_NOW), 'วันพฤหัสบดี 3 ธันวาคม 2569 (เดือนถัดไป) มี 1 งาน');
  assert.equal(dayCellLabel('2026-11-29', '2026-12', '2026-11-30', [], CAL_NOW), 'วันอาทิตย์ 29 พฤศจิกายน 2569 (เดือนก่อน) ไม่มีงาน');
});

test('calendarGridRange loads every day the grid shows; the cells hold the jobs of the days around the month too', () => {
  assert.deepEqual(plain(calendarGridRange(new Date(2026, 10, 1))), { start: '2026-11-01', end: '2026-12-05' });
  assert.deepEqual(plain(calendarGridRange(new Date(2026, 11, 1))), { start: '2026-11-29', end: '2027-01-02' });
  const cells = buildCalendarCells(new Date(2026, 10, 1), [calJob('a', 'pending', '2026-12-03'), calJob('b', 'pending', '2026-11-30'), calJob('c', 'pending', null)]);
  assert.equal(cells.length, 35);
  assert.equal(cells[0].dateKey, '2026-11-01');
  const dec3 = cells.find((cell) => cell.dateKey === '2026-12-03');
  assert.equal(dec3.inCurrentMonth, false);
  assert.deepEqual(plain(dec3.jobs.map((job) => job.job_order_id)), ['a']);
  assert.equal(cells.reduce((sum, cell) => sum + cell.jobs.length, 0), 2);
});

test('the day drawer: title, "{n} งาน · {ชิ้น} ชิ้น", back label, row meta and overdue first (K3, K5)', () => {
  assert.equal(dayTitle('2026-11-30', '2026-11-30'), 'วันจันทร์ 30 พ.ย. 2569 (วันนี้)');
  assert.equal(dayTitle('2026-12-06', '2026-11-30'), 'วันอาทิตย์ 6 ธ.ค. 2569');
  assert.equal(daySummary([calJob('a', 'pending', '2026-11-30', 40), calJob('b', 'in_progress', '2026-11-30', 150)]), '2 งาน · 190 ชิ้น');
  assert.equal(daySummary([calJob('a', 'pending', '2026-11-30', 1200), calJob('b', 'completed', '2026-11-30', 98, { job_order_defect_qty: 2 })]), '2 งาน · 1,298 ชิ้น');
  assert.equal(daySummary([]), '0 งาน · 0 ชิ้น');
  assert.equal(dayBackLabel('2026-11-05'), 'กลับไปวันที่ 5');
  assert.equal(dayRowMeta(calJob('1', 'pending', '2026-11-28', 120), CAL_NOW), 'JO1 · 120 ชิ้น · รอดำเนินการ · เลย 2 วัน');
  assert.equal(dayRowMeta(calJob('2', 'completed', '2026-11-28', 98, { job_order_defect_qty: 2 }), CAL_NOW), 'JO2 · 98 ชิ้น · เสีย 2 · ผลิตเสร็จแล้ว');
  assert.equal(dayRowMeta(calJob('3', 'cancelled', '2026-11-28', 5), CAL_NOW), 'JO3 · 5 ชิ้น · ยกเลิกการผลิต');
  assert.equal(dayTone(calJob('4', 'in_progress', '2026-11-28'), CAL_NOW), 'danger');
  assert.equal(dayTone(calJob('5', 'in_progress', '2026-11-30'), CAL_NOW), 'info');
  assert.equal(dayTone(calJob('6', 'cancelled', '2026-11-28'), CAL_NOW), 'neutral');
  const day = [calJob('x', 'completed', '2026-11-28'), calJob('y', 'pending', '2026-11-28'), calJob('z', 'cancelled', '2026-11-28'), calJob('w', 'in_progress', '2026-11-28')];
  assert.deepEqual(plain(lateFirst(day, CAL_NOW).map((job) => job.job_order_id)), ['y', 'w', 'x', 'z']);
  // 00:30 on 30 Nov in Bangkok is still 29 Nov in UTC: the job belongs to the Bangkok day.
  assert.deepEqual(plain(jobsOfDay([...day, calJob('t', 'pending', '2026-11-29T17:30:00Z')], '2026-11-30', CAL_NOW).map((job) => job.job_order_id)), ['t']);
});

test('unfinishedJobs: pending and in progress only, nearest target day first, four at most (K4)', () => {
  const jobs = [
    calJob('a', 'pending', '2026-12-04'), calJob('b', 'completed', '2026-11-01'), calJob('c', 'in_progress', '2026-11-20'),
    calJob('d', 'pending', '2026-12-02'), calJob('e', 'cancelled', '2026-11-02'), calJob('f', 'pending', null), calJob('g', 'in_progress', '2026-12-01'),
  ];
  assert.deepEqual(plain(unfinishedJobs(jobs).map((job) => job.job_order_id)), ['c', 'g', 'd', 'a']);
});

// TASK-0382: the one create/copy/edit form.
const { formStart, formLocks, stockToRead, targetDateHelp, ownerLabel } = sourceLoader()('src/app/admin/job-orders/job-form-model.ts');
const editJob = (extra = {}) => ({
  job_order_id: 'j1', job_order_code: 'JO1', job_order_name: 'แก้ว · ดำ', job_order_description: 'ด่วน', job_order_qty: 12, job_order_price: 390,
  job_order_type: 'website', job_order_status: 'pending', product_variant_id: 'v1', size_id: 3, color_id: 4, target_date: '2026-12-10T00:00:00.000Z',
  jobOrderMaterials: [{ material_id: 'm1', material_qty: 2, material: { material_id: 'm1', material_name: 'แก้วเปล่า' } }],
  employee: { employee_id: 'e1', employee_firstname: 'สมชาย', employee_lastname: 'ใจดี' }, custom_request: null, ...extra,
});

test('formStart: create starts today with no price; a copy, a calendar day and a product seed fill their parts', () => {
  assert.deepEqual(plain(formStart('create', '2026-12-07', null)), {
    type: 'website', variantId: '', name: '', description: '', qty: '1', price: '0', targetDate: '2026-12-07', sizeId: '', colorId: '', materials: [{ material_id: '', material_qty: 1 }],
  });
  const copy = plain(formStart('create', '2026-12-07', { job_order_name: 'แก้ว (copy)', job_order_qty: 5, job_order_type: 'purchase', size_id: 3, color_id: 4, target_date: '2026-12-01', jobOrderMaterials: [{ material_id: 'm1', material_qty: 2 }] }));
  assert.equal(copy.price, '0');
  assert.equal(copy.type, 'purchase');
  assert.equal(copy.qty, '5');
  assert.equal(copy.targetDate, '2026-12-01');
  assert.deepEqual(copy.materials, [{ material_id: 'm1', material_qty: 2 }]);
  assert.equal(formStart('create', '2026-12-07', { target_date: '2026-12-15' }).targetDate, '2026-12-15');
  assert.equal(formStart('create', '2026-12-07', { product_variant_id: 'v9' }).variantId, 'v9');
});

test('formStart: edit starts from the job; an undated job opens with an empty date to pick (F3)', () => {
  const start = plain(formStart('edit', '2026-12-07', null, editJob()));
  assert.deepEqual(start, {
    type: 'website', variantId: 'v1', name: 'แก้ว · ดำ', description: 'ด่วน', qty: '12', price: '390', targetDate: '2026-12-10', sizeId: '3', colorId: '4',
    materials: [{ material_id: 'm1', material_qty: 2, material_name: 'แก้วเปล่า' }],
  });
  assert.equal(formStart('edit', '2026-12-07', null, editJob({ target_date: null })).targetDate, '');
  assert.deepEqual(plain(formStart('edit', '2026-12-07', null, editJob({ jobOrderMaterials: [], job_order_materials: undefined })).materials), [{ material_id: '', material_qty: 1 }]);
});

test('formLocks: create locks nothing; edit locks Custom out or in, and a Custom request job its quantity and materials (F5)', () => {
  assert.deepEqual(plain(formLocks('create', null)), { lockedTypes: [], typeNote: false, fromRequest: false });
  assert.deepEqual(plain(formLocks('edit', editJob())), { lockedTypes: ['custom'], typeNote: true, fromRequest: false });
  assert.deepEqual(plain(formLocks('edit', editJob({ job_order_type: 'purchase' }))), { lockedTypes: ['custom'], typeNote: true, fromRequest: false });
  assert.deepEqual(plain(formLocks('edit', editJob({ job_order_type: 'custom' }))), { lockedTypes: ['website', 'purchase', 'custom'], typeNote: true, fromRequest: false });
  assert.deepEqual(plain(formLocks('edit', editJob({ job_order_type: 'custom', custom_request: { code: 'CU1', sale_order_code: 'SO1' } }))), { lockedTypes: ['website', 'purchase', 'custom'], typeNote: true, fromRequest: true });
});

test('stockToRead: each material once per opening, so a changed row reads only its own (F9)', () => {
  assert.deepEqual(plain(stockToRead(['m1', 'm2', '', 'm1'], new Set())), ['m1', 'm2']);
  assert.deepEqual(plain(stockToRead(['m1', 'm3'], new Set(['m1', 'm2']))), ['m3']);
  assert.deepEqual(plain(stockToRead(['m1', 'm2'], new Set(['m1', 'm2']))), []);
});

test('targetDateHelp names the weekday and the days to go; ownerLabel shows the job assignee when editing (F2, F3)', () => {
  assert.equal(targetDateHelp('2026-12-10', '2026-12-07'), 'วันพฤหัสบดี · อีก 3 วัน');
  assert.equal(targetDateHelp('2026-12-07', '2026-12-07'), 'วันจันทร์ · วันนี้');
  assert.equal(targetDateHelp('2026-12-01', '2026-12-07'), 'วันอังคาร · ผ่านมาแล้ว 6 วัน');
  assert.equal(targetDateHelp('', '2026-12-07'), '');
  assert.equal(targetDateHelp('2026-13-40', '2026-12-07'), '');
  assert.equal(ownerLabel('create', null, 'สมหญิง'), 'สมหญิง (คุณ)');
  assert.equal(ownerLabel('edit', editJob(), 'สมหญิง'), 'สมชาย ใจดี');
  assert.equal(ownerLabel('edit', editJob({ employee: { employee_id: 'e2', employee_fullname: 'คุณเอ' } }), 'สมหญิง'), 'คุณเอ');
  assert.equal(ownerLabel('edit', editJob({ employee: undefined }), 'สมหญิง'), 'ยังไม่มอบหมาย');
});
