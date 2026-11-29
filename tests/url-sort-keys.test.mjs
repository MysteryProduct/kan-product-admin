import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import ts from 'typescript';

// TASK-0375: `?sort=` comes from the URL, so an inherited key such as `constructor` must fall back to
// the default sort. Each page's own readSort is taken from its source and run against a stand-in SORTS.
const here = dirname(fileURLToPath(import.meta.url));
const pages = {
  'payment-receipts': /const readSort = \(value: string \| null\): ReceiptSort =>\s*[^;]+;/,
  'sale-orders': /function readSort\(value: string \| null\): SortKey \{[^}]+\}/,
};

function readSortOf(page) {
  const source = readFileSync(join(here, `../src/app/admin/${page}/page.tsx`), 'utf8');
  const found = source.match(pages[page]);
  assert.ok(found, `${page}: readSort not found`);
  const { outputText } = ts.transpileModule(`${found[0]}\nreturn readSort;`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  });
  return new Function('SORTS', outputText)({ newest: {}, oldest: {} });
}

for (const page of Object.keys(pages)) {
  test(`${page}: a sort key from the URL must be an own key of SORTS`, () => {
    const readSort = readSortOf(page);
    assert.equal(readSort('oldest'), 'oldest');
    for (const value of ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'nope', '', null]) {
      assert.equal(readSort(value), 'newest', String(value));
    }
  });
}
