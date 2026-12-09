import assert from 'node:assert/strict';
import test from 'node:test';
import sourceLoader from './load-source.mjs';

// TASK-0409 R3: pages are filled by measured row height, never by a fixed row count.
const loaded = sourceLoader()('src/components/print/paginate.ts');
// The module runs in its own realm: compare plain copies.
const paginate = (input) => JSON.parse(JSON.stringify(loaded.paginate(input)));
const rooms = { first: 800, next: 900 };
const one = (pages) => pages.map((page) => page.map((i) => i + 1).join(',')).join(' | ');

test('rows and the closing block that fit stay on one page', () => {
  const { pages, tooTall } = paginate({ rows: [56, 56, 122], rooms, closing: 300 });
  assert.equal(one(pages), '1,2,3');
  assert.deepEqual(tooTall, []);
});

test('an empty table is still one page', () => {
  assert.deepEqual(paginate({ rows: [], rooms, closing: 300 }).pages, [[]]);
});

test('tall rows end a page sooner than short ones: no fixed count', () => {
  const short = paginate({ rows: Array(14).fill(56), rooms, closing: 0 }).pages;
  const tall = paginate({ rows: Array(14).fill(122), rooms, closing: 0 }).pages;
  assert.equal(short.length, 1);
  assert.equal(tall[0].length, 6); // 6 × 122 = 732 ≤ 800 < 854
  // 7 × 122 = 854 ≤ 900 on page 2; row 14 alone would end the table, so row 13 joins it.
  assert.equal(one(tall), '1,2,3,4,5,6 | 7,8,9,10,11,12 | 13,14');
});

test('the prototype case: 32 rows with five-line names', () => {
  const rows = '57,122,56,122,122,56,122,56,122,56,56,56,78,56,56,122,56,56,56,56,56,56,122,56,56,56,56,56,56,122,56,56'
    .split(',')
    .map(Number);
  const { pages } = paginate({ rows, rooms: { first: 765.5, next: 860.5 }, closing: 152 });
  for (const [i, page] of pages.entries()) {
    const used = page.reduce((sum, r) => sum + rows[r], 0) + (i === pages.length - 1 ? 152 : 0);
    assert.ok(used <= (i ? 860.5 : 765.5), `page ${i + 1} holds ${used}`);
  }
  assert.deepEqual(pages.flat(), rows.map((_, i) => i));
  assert.ok(pages.at(-1).length >= 2);
});

test('when the closing block does not fit, the last two rows go with it to a new page', () => {
  const rows = Array(14).fill(56); // 784 on page 1, closing 300 does not fit
  const { pages } = paginate({ rows, rooms, closing: 300 });
  assert.equal(one(pages), '1,2,3,4,5,6,7,8,9,10,11,12 | 13,14');
});

test('the closing block never stands with one row while the page before can give one', () => {
  // 14 rows fill page 1 exactly; row 15 alone would carry the totals.
  const rows = [...Array(14).fill(57), 50];
  const { pages } = paginate({ rows, rooms: { first: 800, next: 900 }, closing: 100 });
  assert.equal(pages.at(-1).length, 2);
  assert.equal(one(pages), '1,2,3,4,5,6,7,8,9,10,11,12,13 | 14,15');
});

test('a document of one row keeps it with the closing block', () => {
  const { pages } = paginate({ rows: [700], rooms, closing: 300 });
  assert.equal(one(pages), '1');
});

test('a row taller than a whole page is reported and stands alone', () => {
  const { pages, tooTall } = paginate({ rows: [56, 2000, 56], rooms, closing: 0 });
  assert.deepEqual(tooTall, [1]);
  assert.equal(one(pages), '1 | 2 | 3');
});

test('a closing block too tall for the last page is flagged, so that page flows instead of clipping (F3)', () => {
  // Review probe: two rows moved with a 700px closing need 1000px on a 900px page.
  const tall = paginate({ rows: [...Array(14).fill(56), 150, 150], rooms, closing: 700 });
  assert.equal(tall.closingTooTall, true);
  const longNote = paginate({ rows: [56], rooms, closing: 1000 });
  assert.equal(longNote.closingTooTall, true);
  assert.equal(one(longNote.pages), '1');
});

test('a closing block that fits is not flagged', () => {
  assert.equal(paginate({ rows: [56, 56], rooms, closing: 300 }).closingTooTall, false);
  assert.equal(paginate({ rows: Array(14).fill(56), rooms, closing: 300 }).closingTooTall, false);
});
