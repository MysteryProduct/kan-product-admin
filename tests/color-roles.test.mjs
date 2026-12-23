import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sourceLoader from './load-source.mjs';

// TASK-0448: colour roles (vault/standards/references/color-roles.md), read from the real token file.

const src = fileURLToPath(new URL('../src/', import.meta.url));
const css = fs.readFileSync(path.join(src, 'app/globals.css'), 'utf8');
const block = (selector) => {
  const start = css.indexOf(`\n${selector} {`);
  assert.ok(start >= 0, selector);
  return Object.fromEntries(
    [...css.slice(start, css.indexOf('\n}', start)).matchAll(/--([\w-]+):\s*(#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]]),
  );
};
const light = block(':root');
const THEMES = { light, dark: { ...light, ...block('html.dark') } };

const linear = (hex) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
const luminance = (hex) => {
  const [r, g, b] = linear(hex);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const oklab = (hex) => {
  const [r, g, b] = linear(hex);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459085 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
};
const distance = (a, b) => Math.hypot(...oklab(a).map((v, i) => v - oklab(b)[i]));

for (const [name, t] of Object.entries(THEMES)) {
  test(`${name}: danger stands apart from the action orange`, () => {
    assert.ok(distance(t.action, t.danger) >= 0.1, distance(t.action, t.danger).toFixed(3));
    assert.ok(distance(t['brand-soft'], t['danger-soft']) >= 0.025, distance(t['brand-soft'], t['danger-soft']).toFixed(3));
  });

  test(`${name}: status words read on their own ground and on every page ground`, () => {
    for (const tone of ['success', 'warning', 'danger', 'info', 'neutral']) {
      assert.ok(contrast(t[tone], t[`${tone}-soft`]) >= 4.5, `${tone} on its soft ground`);
    }
    for (const ground of ['bg-page', 'bg-surface', 'bg-subtle', 'bg-muted']) {
      assert.ok(contrast(t.danger, t[ground]) >= 4.5, `danger on ${ground}`);
    }
    // A wrong field keeps the ordinary ground (TASK-0480): what is typed and its hint.
    for (const ink of ['ink', 'ink-subtle']) assert.ok(contrast(t[ink], t['bg-surface']) >= 4.5, `${ink} in a field`);
    assert.ok(contrast(t['bg-surface'], t.danger) >= 4.5, 'danger button, hovered');
    assert.ok(contrast(t['ink-muted'], t['bg-muted']) >= 4.5, 'a button that is off');
  });

  test(`${name}: chart series read on a card`, () => {
    for (const n of [1, 2, 3, 4, 5]) assert.ok(contrast(t[`chart-${n}`], t['bg-surface']) >= 3, `chart-${n}`);
  });
}

test('one status, one tone: waiting is warning, overdue is danger, new is info', () => {
  const tones = sourceLoader()('src/lib/status-tones.ts');
  assert.equal(tones.STORE_CANCELLATION_STATUS_TONE.pending, 'warning');
  assert.equal(tones.STORE_PICKUP_STATUS_TONE.pending_review, 'warning');
  assert.equal(tones.STORE_PICKUP_STATUS_TONE.overdue, 'danger');
  assert.equal(tones.CONTACT_REQUEST_STATUS_TONE.new, 'info');
  for (const map of Object.values(tones)) assert.ok(!Object.values(map).includes('brand'));

  const pending = fs.readFileSync(path.join(src, 'components/dashboard/PendingWork.tsx'), 'utf8');
  const toneOf = (key) => new RegExp(`key: "${key}"[^}]*?tone: "(\\w+)"`).exec(pending)?.[1];
  assert.equal(toneOf('store_cancellations_to_decide'), 'warning');
  assert.equal(toneOf('store_orders_to_review'), 'warning');
  assert.equal(toneOf('store_pickups_overdue'), 'danger');
});

test('the header bell draws each waiting item in the same tone as the Dashboard', () => {
  const { pendingNotices } = sourceLoader()('src/components/dashboard/PendingWork.tsx');
  const tones = Object.fromEntries(
    pendingNotices({ store_cancellations_to_decide: 1, store_refunds_unfinished: 1, contact_requests_new: 1 }).map((n) => [n.key, n.tone]),
  );
  assert.deepEqual(tones, { store_cancellations_to_decide: 'warning', store_refunds_unfinished: 'danger', contact_requests_new: 'info' });
  assert.match(fs.readFileSync(path.join(src, 'components/layout/NotificationPanel.tsx'), 'utf8'), /data-tone=\{notice\.tone\}/);
});

test('no page style recolours a button that is off', () => {
  const rule = /\.ka-btn:is\(:disabled[^{]*\{([^}]*)\}/.exec(fs.readFileSync(path.join(src, 'app/components.css'), 'utf8'))?.[1];
  assert.ok(rule);
  for (const prop of ['background', 'color', 'border-color']) assert.match(rule, new RegExp(`(?:^|[; ])${prop}: [^;]*!important`), prop);
});

test('the stock pages do not use the brand tile as a status or a type', () => {
  for (const file of ['page.tsx', 'components/history-tab.tsx']) {
    assert.doesNotMatch(fs.readFileSync(path.join(src, 'app/admin/stock', file), 'utf8'), /tone: 'br'/, file);
  }
});

test('a wrong field keeps the ordinary ground (TASK-0480)', () => {
  const files = fs.readdirSync(src, { recursive: true }).map(String);
  for (const file of files.filter((name) => name.endsWith('.css'))) {
    const text = fs.readFileSync(path.join(src, file), 'utf8');
    for (const [, selector, body] of text.matchAll(/([^{}]*)\{([^{}]*)\}/g))
      if (/aria-invalid|data-invalid|data-error|data-bad|--err\b/.test(selector)) {
        assert.doesNotMatch(body, /background[^;]*danger/, `${file}: ${selector.trim()}`);
        assert.match(body, /border(-color)?:[^;]*danger/, `${file}: ${selector.trim()}`);
      }
  }
  for (const file of files.filter((name) => name.endsWith('.tsx')))
    assert.doesNotMatch(
      fs.readFileSync(path.join(src, file), 'utf8'),
      /className=\{`ka-(?:input|textarea|select)[^`]*bg-\[var\(--danger/,
      file,
    );
});

test('a wrong field keeps its danger edge under the pointer and while typing (TASK-0480)', () => {
  // These controls have a hover or focus rule that outranks the plain wrong-field rule.
  for (const [file, selector] of [
    ['components.css', '.ka-select__trigger[aria-invalid="true"]:hover:not(:disabled)'],
    ['components-ui.css', '.ka-datefield[data-invalid]:has(.ka-datefield__input:focus-visible)'],
    ['admin/sale-orders/sale-orders.css', '.ka-so-stepper[data-bad]:has(input:focus-visible)'],
  ]) {
    const text = fs.readFileSync(path.join(src, 'app', file), 'utf8');
    const body = text.slice(text.indexOf(selector)).split('}')[0];
    assert.ok(text.includes(selector), selector);
    assert.match(body, /border-color: var\(--danger\)/, selector);
  }
});
