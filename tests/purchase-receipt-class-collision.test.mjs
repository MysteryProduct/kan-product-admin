import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// TASK-0387: a route's stylesheet stays loaded after client navigation away from it, so payment-receipts.css
// and purchase-receipt.css reach each other's pages. The purchase receipt list and form use the `ka-prc`
// prefix; these checks fail when either side styles a class the other one renders.

const PR = 'src/app/admin/purchase-receipt';
const PAY = 'src/app/admin/payment-receipts';
const LIST = process.env.PRC_LIST_SOURCE || `${PR}/page.tsx`;
const FORM = process.env.PRC_FORM_SOURCE || `${PR}/components/receipt-form.tsx`;
const OWN_CSS = process.env.PRC_CSS_SOURCE || `${PR}/purchase-receipt.css`;
// Still defined here for payment-receipts/components/receipt-detail.tsx (TASK-0386 R11); out of TASK-0387's scope.
const KNOWN_SHARED = new Set(['ka-pr-dl__wide']);

const read = (path) => readFileSync(path, 'utf8');
const withoutComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');
// Every `ka-pr…` token in source, literal or inside a template string.
const used = (source) => new Set(source.match(/(?<![\w-])ka-pr[\w-]*/g) ?? []);
const styled = (css) => new Set([...withoutComments(css).matchAll(/\.(ka-pr[\w-]*)/g)].map((m) => m[1]));
// Every class selector in a stylesheet, whatever its prefix.
const classes = (css) => new Set([...withoutComments(css).matchAll(/\.(-?[A-Za-z_][\w-]*)/g)].map((m) => m[1]));
// The selectors of every style rule (keyframe steps left out).
const selectors = (css) =>
  [...withoutComments(css).matchAll(/([^{}]+)\{/g)]
    .map((m) => m[1].trim())
    .filter((text) => !text.startsWith('@'))
    .flatMap((text) => text.split(','))
    .map((one) => one.trim())
    .filter((one) => one && !/^(from|to|[\d.]+%)$/.test(one));
// Class names hold only word characters and hyphens, so they go into the pattern as they are.
const mentions = (source, name) => new RegExp(`(?<![\\w-])${name}(?![\\w-])`).test(source);
const both = (a, b) => [...a].filter((name) => b.has(name)).sort();
const files = (dir, ext) =>
  readdirSync(dir, { recursive: true })
    .filter((name) => name.endsWith(ext))
    .map((name) => join(dir, name));

test('R1: the list, the order picker and the form sit under ka-prc, not ka-pr', () => {
  const roots = [read(LIST), read(FORM)].flatMap((src) => [...src.matchAll(/className="ka-page-body ka-po[^"]*"/g)].map((m) => m[0]));
  assert.equal(roots.length, 3, roots.join('\n'));
  for (const root of roots) {
    const names = root.slice('className="'.length, -1).split(' ');
    assert.ok(names.includes('ka-prc') && !names.includes('ka-pr'), root);
  }
});

test('R2/R5: no class the list or the form renders is styled by payment-receipts.css', () => {
  const css = read(`${PAY}/payment-receipts.css`);
  // Comparing ka-pr names is enough only while every rule there needs a ka-pr class.
  assert.deepEqual(selectors(css).filter((one) => !/\.ka-pr/.test(one)), []);
  const theirs = styled(css);
  assert.deepEqual(both(used(read(LIST)), theirs), []);
  assert.deepEqual(both(used(read(FORM)), theirs), []);
});

test('R3/R5: purchase-receipt.css styles no class the payment-receipts pages render, apart from the known shared one', () => {
  const theirs = files(PAY, '.tsx').map(read).join('\n');
  const shared = [...classes(read(OWN_CSS))].filter((name) => !KNOWN_SHARED.has(name) && mentions(theirs, name)).sort();
  assert.deepEqual(shared, []);
});

test('D2: no other stylesheet in src defines the ka-prc prefix', () => {
  const others = files('src', '.css').filter((path) => !path.replace(/\\/g, '/').endsWith(`${PR}/purchase-receipt.css`));
  const found = others.flatMap((path) => [...styled(read(path))].filter((name) => /^ka-prc(?![a-z0-9])/.test(name)).map((name) => `${path}: .${name}`));
  assert.deepEqual(found, []);
});
