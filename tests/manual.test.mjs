import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sourceLoader from './load-source.mjs';

const load = sourceLoader({ 'react/jsx-runtime': { jsx: () => null, jsxs: () => null } });
const { articles } = load('src/manual/content.ts');
const { manualMistakes } = load('src/manual/check.ts');
const { GUIDE_PAGES, guideFor } = load('src/manual/guides.ts');
const { articleGroups, articlesOn, canReadArticle, readableGuide, searchArticles } = load('src/manual/library.ts');
const { getMenuNamesFromPath, STOCK_MENUS } = load('src/lib/permission-routes.ts');
const { adminMenu, getMenuTrail } = load('src/lib/admin-menu.tsx');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// The routes the app really has, a dynamic segment written as `*`.
const pagesDir = path.join(root, 'src', 'app', 'admin');
const routes = new Set(
  fs.readdirSync(pagesDir, { recursive: true })
    .map((file) => file.replaceAll('\\', '/'))
    .filter((file) => file.endsWith('/page.tsx'))
    .map((file) => `/admin/${file.slice(0, -'/page.tsx'.length).replace(/\[[^\]]+\]/g, '*')}`),
);
const facts = {
  routeExists: (route) => routes.has(route),
  menusOfPath: getMenuNamesFromPath,
  fileExists: (src) => fs.existsSync(path.join(root, 'public', src)),
};
// Arrays made inside the loader's VM have another Array prototype.
const plain = (value) => JSON.parse(JSON.stringify(value));
const mistakes = (list, pages) => plain(manualMistakes(list, { ...facts, ...(pages && { pages }) }));
const ids = (list) => plain(list.map((article) => article.id));
const first = plain(articles[0]);

test('the manual has no broken id, link, page, route, menu or image', () => {
  assert.deepEqual(mistakes(articles), []);
});

test('each kind of broken content is reported with its article or page', () => {
  const withFirst = (change) => mistakes([{ ...first, ...change }, ...articles.slice(1)]);
  assert.deepEqual(mistakes([...articles, first]), [`${first.id}: duplicate id`]);
  assert.deepEqual(withFirst({ next: 'nope' }), [`${first.id}: link to unknown article "nope"`]);
  assert.deepEqual(withFirst({ requires: [{ text: 'x', article: 'gone' }] }), [`${first.id}: link to unknown article "gone"`]);
  assert.deepEqual(withFirst({ alsoOn: ['nowhere'] }), [`${first.id}: unknown page "nowhere"`]);
  assert.deepEqual(
    withFirst({ steps: [{ text: 'x', image: { src: '/manual/none.png', alt: '', width: 1, height: 1 } }] }),
    [`${first.id}: missing image "/manual/none.png"`],
  );
  const [page, ...rest] = plain(GUIDE_PAGES);
  assert.deepEqual(mistakes(articles, [{ ...page, path: '/admin/none', articleRoutes: {} }, ...rest]), [`${page.key}: unknown route "/admin/none"`]);
  assert.deepEqual(mistakes(articles, [{ ...page, menu: 'colors' }, ...rest]), [`${page.key}: menu "colors" but the route checks "sale_orders"`]);
  assert.deepEqual(mistakes(articles, plain(GUIDE_PAGES).map((item) => (item.key === 'stock' ? { ...item, menu: STOCK_MENUS[0] } : item))), [
    `stock: menu "${STOCK_MENUS[0]}" but the route checks "${STOCK_MENUS.join(', ')}"`,
  ]);
  assert.deepEqual(
    mistakes(articles, [{ ...page, articleRoutes: { [`${page.path}/new`]: 'none' } }, ...rest]),
    [`${page.key}: route opens unknown article "none"`],
  );
  const opens = first.id;
  assert.deepEqual(mistakes(articles, [{ ...page, path: `${page.path}/nope`, articleRoutes: {} }, ...rest]), [`${page.key}: unknown route "${page.path}/nope"`]);
  assert.deepEqual(
    mistakes(articles, [{ ...page, articleRoutes: { [`${page.path}/nwe`]: opens } }, ...rest]),
    [`${page.key}: unknown route "${page.path}/nwe"`],
  );
  assert.deepEqual(
    mistakes(articles, [{ ...page, articleRoutes: { '/admin/products/new': opens } }, ...rest]),
    [`${page.key}: unknown route "/admin/products/new"`],
  );
  assert.deepEqual(mistakes(articles, [{ ...page, articleRoutes: { [`${page.path}/*/edit`]: opens } }, ...rest]), []);
});

test('a create page opens on its article, other pages on the list, pages without help on nothing', () => {
  assert.equal(guideFor('/admin/sale-orders/new').articleId, 'sale-order-create');
  assert.equal(guideFor('/admin/sale-orders').articleId, null);
  assert.equal(guideFor('/admin/sale-orders/12/edit').page.key, 'sale-orders');
  for (const path of ['/admin/stock', '/admin/stock/product/12']) {
    assert.equal(guideFor(path).page.key, 'stock');
    assert.equal(guideFor(path).articleId, null);
  }
  assert.equal(guideFor('/admin/sale-orders-old'), null);
  assert.equal(guideFor('/admin/employees'), null);
});

test('articles follow the menu permission of their own page', () => {
  const salesOnly = (menu) => menu === 'sale_orders';
  const readable = articles.filter((article) => canReadArticle(article, salesOnly));
  const open = ['overview', 'sale-orders', 'custom-post-production'];
  assert.deepEqual(ids(readable), ids(articles.filter((article) => open.includes(article.page))));
  assert.ok(ids(articlesOn(readable, 'sale-orders')).includes('sale-order-create'));
  assert.ok(!ids(articlesOn(readable, 'sale-orders')).includes('receive-payment'));
  assert.ok(!ids(searchArticles(readable, 'รับชำระเงิน')).includes('receive-payment'));
  assert.ok(canReadArticle({ ...first, page: 'overview' }, () => false));
});

test('viewing any one of the stock page menus gives its article; none of them does not', () => {
  const readable = (menus) => ids(articlesOn(articles.filter((article) => canReadArticle(article, (menu) => menus.includes(menu))), 'stock'));
  for (const menu of ['stock_material', 'stock_product', 'store_fulfillment']) assert.deepEqual(readable([menu]), ['stock-view'], menu);
  assert.deepEqual(readable(['products', 'materials', 'sale_orders']), []);
});

test('a page has help only for those who may read its articles; add on stock alone opens the page without it', () => {
  const allow = (...granted) => (menu, action) => granted.includes(`${menu}:${action}`);
  for (const menu of STOCK_MENUS) assert.equal(readableGuide('/admin/stock', allow(`${menu}:view`)).page.key, 'stock', menu);
  assert.equal(readableGuide('/admin/stock', allow('stock_material:add', 'stock_product:add')), null);
  assert.equal(readableGuide('/admin/sale-orders/new', allow('sale_orders:view')).articleId, 'sale-order-create');
  assert.equal(readableGuide('/admin/employees', () => true), null);
});

test('search reads titles first, then steps without their label marks', () => {
  assert.equal(searchArticles(articles, 'รับชำระ')[0].id, 'receive-payment');
  assert.deepEqual(ids(searchArticles(articles, 'คลิก บันทึกใบสั่งขาย')), ['sale-order-create']);
  assert.equal(searchArticles(articles, 'ไม่มีคำนี้แน่').length, 0);
  assert.equal(searchArticles(articles, '  ').length, 0);
});

test('every article is in exactly one group of the manual', () => {
  const grouped = articleGroups(articles).flatMap((group) => group.articles);
  assert.deepEqual(ids(grouped).sort(), ids(articles).sort());
});

test('the manual is in the menu without asking for a permission', () => {
  const item = adminMenu[0].items.at(-1);
  assert.equal(item.href, '/admin/manual');
  assert.equal(item.subItems, undefined);
  assert.equal(getMenuNamesFromPath('/admin/manual/sale-order-create').length, 0);
  assert.deepEqual(plain(getMenuTrail('/admin/manual/sale-order-create')), ['คู่มือการใช้งาน']);
});
