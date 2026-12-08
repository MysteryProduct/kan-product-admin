import { test } from 'node:test';
import assert from 'node:assert/strict';
import sourceLoader from './load-source.mjs';

// TASK-0391: the calendar maths and typed-text reading behind DateField.
const {
  parseDateText, formatDateField, formatDateLong, rangeMessage, invalidDateMessage, monthGrid, moveByKey, addMonths, clampIso,
  boundRange,
} = sourceLoader()('src/lib/date-field.ts');

test('parseDateText reads Buddhist-era, 2-digit and Christian-era dates to YYYY-MM-DD', () => {
  for (const text of ['7/12/2569', '7-12-2569', '7.12.69', '7/12/2026', ' 07/12/2569 ', '7 12 2569', '7 ธ.ค. 2569', '7 ธันวาคม 2569']) {
    assert.equal(parseDateText(text), '2026-12-07', text);
  }
});

test('parseDateText rejects dates that do not exist and partial text', () => {
  assert.equal(parseDateText('29/2/2567'), '2024-02-29');
  assert.equal(parseDateText('1/1/1900'), '1900-01-01');
  assert.equal(parseDateText('31/12/2742'), '2199-12-31');
  for (const text of ['29/2/2568', '31/2/2569', '31/4/2569', '0/1/2569', '1/13/2569', '7/12', '7/12/25690', 'abc', '', '7/12/2569x', '7 ธค 2569x', '7 มกรา 2569',
    // Years outside พ.ศ. 2443–2742 / ค.ศ. 1900–2199 are typos, never a short or 2-digit-year value (TASK-0391 F1).
    '1/1/0999', '1/1/0001', '1/1/1899', '7/12/2399', '7/12/2400', '1/1/2743']) {
    assert.equal(parseDateText(text), null, text);
  }
});

test('formatDateField shows a Thai short date and nothing for an empty or bad value', () => {
  assert.equal(formatDateField('2026-12-07'), '7 ธ.ค. 2569');
  assert.equal(formatDateField('2027-01-31'), '31 ม.ค. 2570');
  assert.equal(formatDateField(''), '');
  assert.equal(formatDateField('2026-02-30'), '');
  assert.equal(formatDateLong('2026-12-07'), 'วันจันทร์ 7 ธันวาคม 2569');
  // What the field shows can be typed back unchanged.
  assert.equal(parseDateText(formatDateField('2026-12-07')), '2026-12-07');
});

test('rangeMessage names the allowed range, either bound alone, and passes dates inside it', () => {
  assert.equal(rangeMessage('2026-12-01', '2026-12-05', '2026-12-20'), 'เลือกได้ตั้งแต่ 5 ธ.ค. 2569 ถึง 20 ธ.ค. 2569');
  assert.equal(rangeMessage('2026-12-21', '2026-12-05', '2026-12-20'), 'เลือกได้ตั้งแต่ 5 ธ.ค. 2569 ถึง 20 ธ.ค. 2569');
  assert.equal(rangeMessage('2026-12-05', '2026-12-05', '2026-12-20'), null);
  assert.equal(rangeMessage('2026-12-20', '2026-12-05', '2026-12-20'), null);
  assert.equal(rangeMessage('2026-12-04', '2026-12-05', ''), 'วันที่ต้องไม่ก่อน 5 ธ.ค. 2569');
  assert.equal(rangeMessage('2026-12-08', undefined, '2026-12-07'), 'วันที่ต้องไม่หลัง 7 ธ.ค. 2569');
  assert.equal(rangeMessage('2030-01-01'), null);
  assert.equal(invalidDateMessage('31/2/2569'), 'ไม่พบวันที่ “31/2/2569” ลองพิมพ์ใหม่ เช่น 7/12/2569');
});

test('monthGrid gives 6 Sunday-first weeks around the month', () => {
  const dec = monthGrid(2026, 11);
  assert.equal(dec.length, 42);
  assert.equal(dec[0], '2026-11-29'); // 1 ธ.ค. 2569 is a Tuesday
  assert.equal(dec[2], '2026-12-01');
  assert.equal(dec[41], '2027-01-09');
  const feb = monthGrid(2026, 1); // 1 ก.พ. 2569 is a Sunday: the grid starts on it
  assert.equal(feb[0], '2026-02-01');
  assert.equal(feb[27], '2026-02-28');
  assert.equal(feb[28], '2026-03-01');
});

test('moveByKey moves by day, week, week edge, month and year, crossing months and years', () => {
  assert.equal(moveByKey('2026-12-31', 'ArrowRight', false), '2027-01-01');
  assert.equal(moveByKey('2026-12-01', 'ArrowLeft', false), '2026-11-30');
  assert.equal(moveByKey('2026-12-29', 'ArrowDown', false), '2027-01-05');
  assert.equal(moveByKey('2026-12-03', 'ArrowUp', false), '2026-11-26');
  assert.equal(moveByKey('2026-12-09', 'Home', false), '2026-12-06'); // Wednesday → Sunday
  assert.equal(moveByKey('2026-12-09', 'End', false), '2026-12-12'); // → Saturday
  assert.equal(moveByKey('2026-01-31', 'PageDown', false), '2026-02-28');
  assert.equal(moveByKey('2026-03-31', 'PageUp', false), '2026-02-28');
  assert.equal(moveByKey('2024-02-29', 'PageDown', true), '2025-02-28');
  assert.equal(moveByKey('2026-12-07', 'PageUp', true), '2025-12-07');
  assert.equal(moveByKey('2026-12-07', 'Enter', false), null);
  assert.equal(addMonths('2026-12-15', 1), '2027-01-15');
});

test('moveByKey never lands on a day outside min/max', () => {
  assert.equal(moveByKey('2026-12-05', 'ArrowLeft', false, '2026-12-05', '2026-12-20'), '2026-12-05');
  assert.equal(moveByKey('2026-12-18', 'ArrowDown', false, '2026-12-05', '2026-12-20'), '2026-12-20');
  assert.equal(moveByKey('2026-12-10', 'PageDown', false, '2026-12-05', '2026-12-20'), '2026-12-20');
  assert.equal(clampIso('2026-12-01', '2026-12-05'), '2026-12-05');
});

test('the calendar range never passes the years typing accepts, and bad stored years show as stored (TASK-0391 F7)', () => {
  assert.deepEqual({ ...boundRange() }, { min: '1900-01-01', max: '2199-12-31' });
  assert.deepEqual({ ...boundRange('2026-12-05', '2026-12-20') }, { min: '2026-12-05', max: '2026-12-20' });
  assert.deepEqual({ ...boundRange('1800-01-01', '2300-01-01') }, { min: '1900-01-01', max: '2199-12-31' });
  const { min, max } = boundRange();
  assert.equal(moveByKey('2199-12-20', 'PageDown', true, min, max), '2199-12-31');
  assert.equal(moveByKey('1900-01-03', 'ArrowUp', false, min, max), '1900-01-01');
  // The range's edge days show as text that reads back to the same day.
  for (const iso of [min, max]) assert.equal(parseDateText(formatDateField(iso)), iso);
  assert.equal(formatDateField('0001-01-01'), '0001-01-01');
  assert.equal(formatDateField('2200-01-01'), '2200-01-01');
});
