import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

// TASK-0469: the policy each page is sent, from the real proxy with Next's own
// request and response. Run: node --test tests/csp.test.mjs
const require = createRequire(import.meta.url);
const { NextRequest } = require('next/server');
const root = fileURLToPath(new URL('../src/', import.meta.url));

function load(file) {
  const { outputText } = ts.transpileModule(fs.readFileSync(root + file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const loaded = { exports: {} };
  new Function('module', 'exports', 'require', outputText)(loaded, loaded.exports, (name) =>
    name.startsWith('./') ? load((file.includes('/') ? 'lib/' : '') + name.slice(2) + '.ts') : require(name),
  );
  return loaded.exports;
}

const ENFORCE = 'content-security-policy';
const REPORT = 'content-security-policy-report-only';
const HOST = 'http://site.test';
delete process.env.NEXT_PUBLIC_API_URL;
const { proxy, config } = load('proxy.ts');
const ask = (path, headers = {}) => proxy(new NextRequest(HOST + path, { headers }));
const directive = (policy, name) => policy.split('; ').find((part) => part.startsWith(name + ' '));
/** What the page itself receives: Next passes it on in this header. */
const forwarded = (response, name) => response.headers.get('x-middleware-request-' + name);
const nonceOf = (policy) => /'nonce-([^']+)'/.exec(policy)?.[1];

test.beforeEach(() => {
  process.env.NODE_ENV = 'production';
  delete process.env.CSP_MODE;
});

test('scripts run by a nonce of their own request, never inline or by eval', async () => {
  const [first, second] = [await ask('/'), await ask('/')].map((answer) => answer.headers.get(ENFORCE));
  assert.ok(nonceOf(first).length >= 22);
  assert.notEqual(nonceOf(first), nonceOf(second));
  const scripts = directive(first, 'script-src');
  assert.match(scripts, /'strict-dynamic'/);
  assert.doesNotMatch(scripts, /unsafe/);
  for (const name of ['object-src', 'base-uri', 'frame-ancestors']) {
    assert.equal(directive(first, name), `${name} 'none'`);
  }
});

test('the page gets the policy its answer carries, whatever the visitor sent', async () => {
  const forged = `script-src 'nonce-forged'`;
  const answer = await ask('/', { [ENFORCE]: forged, [REPORT]: forged });
  assert.equal(forwarded(answer, ENFORCE), answer.headers.get(ENFORCE));
  assert.equal(forwarded(answer, REPORT), null);
  assert.doesNotMatch(answer.headers.get(ENFORCE), /forged/);
});

test('report-only blocks nothing but framing', async () => {
  process.env.CSP_MODE = 'report-only';
  const answer = await ask('/');
  // An enforced policy here, whatever it says, is where Next would look for the nonce.
  assert.equal(answer.headers.get(ENFORCE), null);
  assert.equal(answer.headers.get('x-frame-options'), 'DENY');
  assert.ok(nonceOf(answer.headers.get(REPORT)));
  assert.equal(nonceOf(forwarded(answer, ENFORCE)), nonceOf(answer.headers.get(REPORT)));
});

test('every page has a policy, one that does not exist included', () => {
  const covers = (path) => new RegExp(`^${config.matcher}$`).test(path);
  for (const path of ['/', '/login', '/admin/manual', '/nothing-here', '/_next/other', '/_next/imagefoo', '/manual/none']) assert.ok(covers(path), path);
  for (const path of ['/_next/static/a.js', '/_next/image']) assert.ok(!covers(path), path);
});

test('data and pictures come from the API and nowhere else outside', async () => {
  const policy = (await ask('/admin')).headers.get(ENFORCE);
  const outside = policy.match(/https?:\/\/[^ ;]+/g);
  assert.deepEqual([...new Set(outside)], ['http://localhost:3003']);
  assert.match(directive(policy, 'connect-src'), /http:\/\/localhost:3003/);
  assert.match(directive(policy, 'img-src'), /http:\/\/localhost:3003/);
  assert.equal(directive(policy, 'media-src'), `media-src 'self' blob: http://localhost:3003`);
});

test('pages are rendered per request, or their scripts would have no nonce', () => {
  assert.match(fs.readFileSync(root + 'app/layout.tsx', 'utf8'), /await connection\(\);/);
});
