import { test } from 'node:test';
import assert from 'node:assert/strict';
import axios from 'axios';
import sourceLoader from './load-source.mjs';

// TASK-0400 R5/A5 (browser side): what the reporter sends, to where, how
// often, and that it never sends without a session. Real sources, stubbed
// window, cookie and fetch; the API side is tested in kan-product-api.
function environment({ user = { employee_id: '1', employee_username: 'worker' }, pathname = '/admin/sale-orders/SO-2612000001' } = {}) {
  const posts = [];
  const listeners = {};
  const cookies = new Map(user ? [['user', JSON.stringify(user)]] : []);
  const load = sourceLoader(
    { 'js-cookie': { get: (k) => cookies.get(k), set() {}, remove() {} } },
    {
      window: {
        location: { pathname, assign() {} },
        addEventListener: (type, fn) => (listeners[type] = fn),
        dispatchEvent: () => true,
      },
      localStorage: { removeItem() {} },
      fetch: (url, init) => {
        posts.push({ url, init, body: JSON.parse(init.body) });
        return Promise.resolve({ status: 204 });
      },
    },
  );
  return { load, posts, listeners };
}

const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl';

test('a script error is sent once, as a route template, scrubbed, on the session cookie and not as use of Admin', () => {
  const env = environment();
  const reporter = env.load('src/lib/error-reporter.ts');
  reporter.installErrorReporter();
  const error = new TypeError(`cannot read x of jane@example.com ${JWT}`);
  env.listeners.error({ error, message: error.message });
  env.listeners.error({ error, message: error.message });
  assert.equal(env.posts.length, 1);
  const [{ url, init, body }] = env.posts;
  assert.equal(url, 'http://localhost:3003/client-errors');
  assert.deepEqual([init.credentials, init.headers['X-Background'], init.headers.Authorization], ['include', '1', undefined]);
  assert.equal(body.kind, 'error');
  assert.equal(body.route, '/admin/sale-orders/:id');
  assert.equal(body.name, 'TypeError');
  assert.equal(body.message, 'cannot read x of [email] [jwt]');
  assert.ok(!init.body.includes('SO-2612000001'));
});

test('stops after the per-page cap', () => {
  const env = environment();
  const reporter = env.load('src/lib/error-reporter.ts');
  for (let i = 0; i < reporter.MAX_REPORTS + 3; i += 1) {
    reporter.reportClientError({ kind: 'error', name: 'Error', message: `different ${i}` });
  }
  assert.equal(env.posts.length, reporter.MAX_REPORTS);
});

test('sends nothing without a session', () => {
  const env = environment({ user: null, pathname: '/login' });
  const reporter = env.load('src/lib/error-reporter.ts');
  assert.equal(reporter.reportClientError({ kind: 'error', name: 'Error', message: 'x' }), false);
  assert.equal(env.posts.length, 0);
});

test('the axios interceptor reports a 5xx with its request id, not a 4xx or a cancel', async () => {
  const env = environment();
  const client = env.load('src/lib/axios.ts').default;
  const reject = (status, headers = {}) => (config) =>
    Promise.reject(
      new axios.AxiosError(`Request failed with status code ${status}`, 'ERR_BAD_RESPONSE', config, {}, {
        status,
        data: {},
        headers,
        config,
      }),
    );
  await assert.rejects(client.get('/sale-order/1', { adapter: reject(500, { 'x-request-id': 'abcdef0123456789' }) }));
  await assert.rejects(client.get('/sale-order/2', { adapter: reject(404) }));
  await assert.rejects(client.get('/sale-order/3', { adapter: reject(422) }));
  await assert.rejects(
    client.get('/sale-order/4', {
      adapter: (config) => Promise.reject(new axios.CanceledError('canceled', 'ERR_CANCELED', config)),
    }),
  );
  assert.equal(env.posts.length, 1);
  const [{ body }] = env.posts;
  assert.equal(body.kind, 'api');
  assert.equal(body.status, 500);
  assert.equal(body.requestId, 'abcdef0123456789');
  assert.equal(body.message, 'Request failed with status code 500');
});

test('no answer at all is reported without a status', async () => {
  const env = environment();
  const client = env.load('src/lib/axios.ts').default;
  await assert.rejects(
    client.get('/x', {
      adapter: (config) => Promise.reject(new axios.AxiosError('Network Error', 'ERR_NETWORK', config, {})),
    }),
  );
  assert.equal(env.posts.length, 1);
  assert.equal(env.posts[0].body.status, undefined);
  assert.equal(env.posts[0].body.kind, 'api');
});

test('page routes keep words and replace ids, codes and encoded text', () => {
  const env = environment();
  const { pageRoute } = env.load('src/lib/error-reporter.ts');
  assert.equal(pageRoute('/admin/job-orders/42/edit'), '/admin/job-orders/:id/edit');
  assert.equal(pageRoute('/admin/products/%E0%B8%81'), '/admin/products/:id');
  assert.equal(pageRoute('/'), '/');
});
