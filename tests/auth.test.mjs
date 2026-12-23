import { test } from 'node:test';
import assert from 'node:assert/strict';
import axios from 'axios';
import sourceLoader from './load-source.mjs';

function browserEnvironment() {
  const cookies = new Map();
  const redirects = [];
  const events = [];
  const removedKeys = [];
  const load = sourceLoader(
    {
      'js-cookie': {
        get: (key) => cookies.get(key),
        set: (key, value) => cookies.set(key, value),
        remove: (key) => cookies.delete(key),
      },
    },
    {
      window: {
        location: {
          pathname: '/admin/bank-account',
          assign: (url) => redirects.push(url),
        },
        dispatchEvent: (event) => {
          events.push(event.type);
          return true;
        },
      },
      localStorage: { removeItem: (key) => removedKeys.push(key) },
    },
  );
  return { load, cookies, redirects, events, removedKeys };
}

function rejectedResponse(status, data, beforeReject) {
  return (config) => {
    beforeReject?.(config);
    const response = {
      status,
      data,
      config,
      statusText: 'test response',
      headers: {},
    };
    return Promise.reject(
      new axios.AxiosError(
        'original error',
        'ERR_BAD_RESPONSE',
        config,
        {},
        response,
      ),
    );
  };
}

test('403 preserves the session and Axios response; refreshes permissions', async () => {
  const env = browserEnvironment();
  env.cookies.set('user', 'cached-user');
  const client = env.load('src/lib/axios.ts').default;
  const data = { message: 'Forbidden' };
  await assert.rejects(
    client.post(
      '/bank-account',
      { account_name: 'draft' },
      {
        adapter: rejectedResponse(403, data),
      },
    ),
    (error) => {
      assert.equal(axios.isAxiosError(error), true);
      assert.equal(error.response.status, 403);
      assert.equal(error.response.data, data);
      assert.match(error.message, /ไม่มีสิทธิ์/);
      return true;
    },
  );
  assert.equal(env.cookies.get('user'), 'cached-user');
  assert.deepEqual(env.redirects, []);
  assert.deepEqual(env.events, ['auth:refresh-permissions']);
});

test('401 on login preserves session and stays on the login form', async () => {
  const env = browserEnvironment();
  const client = env.load('src/lib/axios.ts').default;
  await assert.rejects(
    client.post(
      '/auth/employee-login',
      { username: 'worker', password: 'wrong' },
      {
        adapter: rejectedResponse(
          401,
          { message: 'Invalid credentials' },
          (config) => {
            assert.equal(config.headers.Authorization, undefined);
          },
        ),
      },
    ),
    /ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง/,
  );
  assert.deepEqual(env.redirects, []);
  assert.deepEqual(env.events, []);
});

test('401 in the second sign-in step says it ran out of time and touches no session', async () => {
  for (const url of [
    '/auth/employee-login/verify',
    '/auth/employee-login/enroll',
    '/auth/employee-login/enroll/confirm',
  ]) {
    const env = browserEnvironment();
    const client = env.load('src/lib/axios.ts').default;
    await assert.rejects(
      client.post(
        url,
        { step_token: 'late', code: '123456' },
        {
          adapter: rejectedResponse(401, { message: 'x' }, (config) => {
            assert.equal(config.headers.Authorization, undefined);
          }),
        },
      ),
      /หมดเวลา กรุณาเข้าสู่ระบบใหม่/,
    );
    assert.deepEqual(env.redirects, []);
    assert.deepEqual(env.events, []);
  }
});

test('a 401 tells the page its session ran out and leaves the page where it is', async () => {
  const env = browserEnvironment();
  env.cookies.set('user', 'cached-user');
  const client = env.load('src/lib/axios.ts').default;
  await assert.rejects(
    client.get('/auth/status', { adapter: rejectedResponse(401, {}) }),
  );
  assert.equal(env.cookies.get('user'), 'cached-user');
  assert.deepEqual(env.redirects, []);
  assert.deepEqual(env.events, ['auth:session-expired']);
});

test('a late 401 from an old session does not end a new one', async () => {
  const env = browserEnvironment();
  const client = env.load('src/lib/axios.ts').default;
  const { session } = env.load('src/lib/auth-storage.ts');
  await assert.rejects(
    client.get('/user', {
      adapter: rejectedResponse(401, {}, () => {
        session.version += 1;
      }),
    }),
  );
  assert.deepEqual(env.events, []);
});

test('every request carries the cookie and no token; one long after the last touch says so', async () => {
  const env = browserEnvironment();
  const client = env.load('src/lib/axios.ts').default;
  const { activity } = env.load('src/lib/auth-storage.ts');
  const sent = [];
  const adapter = (config) => {
    sent.push([config.withCredentials, config.headers.Authorization, config.headers['X-Background']]);
    return Promise.resolve({ status: 200, data: {}, config, headers: {}, statusText: 'OK' });
  };
  await client.get('/product', { adapter });
  const used = activity.lastSent;
  activity.lastInput -= 61_000;
  await client.get('/product', { adapter });
  assert.deepEqual(sent, [[true, undefined, undefined], [true, undefined, '1']]);
  assert.equal(activity.lastSent, used);
});

test('400 validation arrays retain every message and original response details', async () => {
  const env = browserEnvironment();
  const client = env.load('src/lib/axios.ts').default;
  const data = {
    message: ['email must be an email', 'password should not be empty'],
  };
  await assert.rejects(
    client.post(
      '/user/insertUser',
      {},
      { adapter: rejectedResponse(400, data) },
    ),
    (error) => {
      assert.equal(error.message, data.message.join('\n'));
      assert.equal(error.response.data, data);
      assert.equal(error.response.status, 400);
      return true;
    },
  );
});

test('network failures preserve session and can be retried', async () => {
  const env = browserEnvironment();
  const client = env.load('src/lib/axios.ts').default;
  await assert.rejects(
    client.get('/auth/status', {
      adapter: (config) =>
        Promise.reject(
          new axios.AxiosError('Network Error', 'ERR_NETWORK', config, {}),
        ),
    }),
    /ไม่สามารถเชื่อมต่อ/,
  );
  assert.deepEqual(env.events, []);
  assert.deepEqual(env.redirects, []);
});

test('a failed status refresh does not recursively trigger another refresh', async () => {
  const env = browserEnvironment();
  const client = env.load('src/lib/axios.ts').default;
  await assert.rejects(
    client.get('/auth/status', { adapter: rejectedResponse(403, {}) }),
  );
  assert.deepEqual(env.events, []);
});

test('HTTP error handling also works without browser globals', async () => {
  const load = sourceLoader();
  const client = load('src/lib/axios.ts').default;
  await assert.rejects(
    client.get('/user', { adapter: rejectedResponse(403, {}) }),
    /ไม่มีสิทธิ์/,
  );
});

test('case-insensitive permissions require a literal true and deny missing actions', () => {
  const { permissionMap, hasPermission } = sourceLoader()(
    'src/lib/permissions.ts',
  );
  const map = permissionMap([
    {
      menu: { menu_name: 'Job_Orders' },
      permission_view: true,
      permission_add: false,
    },
  ]);
  assert.equal(hasPermission(map, 'job_orders'), true);
  assert.equal(hasPermission(map, 'JOB_ORDERS'), true);
  assert.equal(hasPermission(map, 'job_orders', 'add'), false);
  assert.equal(hasPermission(map, 'job_orders', 'delete'), false);
  assert.equal(hasPermission(map, 'missing'), false);
  assert.equal(
    hasPermission(
      permissionMap([
        { menu: { menu_name: 'users' }, permission_view: 'true' },
      ]),
      'users',
    ),
    false,
  );
});

test('job and license routes match API menus and only match path boundaries', () => {
  const { getMenuNameFromPath } = sourceLoader()(
    'src/lib/permission-routes.ts',
  );
  assert.equal(getMenuNameFromPath('/admin/job-orders'), 'job_orders');
  assert.equal(getMenuNameFromPath('/admin/job-orders/123'), 'job_orders');
  assert.equal(getMenuNameFromPath('/admin/license'), 'employee_licenses');
  assert.equal(getMenuNameFromPath('/admin/products-other'), null);
});

test('session restoration uses the verified API identity and excludes hashes', () => {
  const { load } = browserEnvironment();
  const { employeeFromStatus, publicEmployee } = load(
    'src/lib/auth-storage.ts',
  );
  const status = {
    status: 'ok',
    user: {
      sub: 'employee-1',
      username: 'current-name',
      login_type: 'employee',
      license_id: 'license-1',
    },
  };
  const cached = {
    employee_id: 'employee-1',
    employee_username: 'old-name',
    employee_firstname: 'First',
    employee_password: 'never-store',
  };
  const employee = employeeFromStatus(status, cached);
  assert.equal(employee.employee_username, 'current-name');
  assert.equal(employee.employee_firstname, 'First');
  assert.equal(employee.employee_password, undefined);
  assert.equal(
    employeeFromStatus(status, { ...cached, employee_id: 'someone-else' })
      .employee_firstname,
    undefined,
  );
  assert.equal(
    employeeFromStatus(
      { ...status, user: { ...status.user, login_type: 'user' } },
      cached,
    ),
    null,
  );
  assert.equal(publicEmployee({ user_id: 'not-employee' }), null);
});

test('corrupt profile cookies do not prevent restoring identity from the API', () => {
  const env = browserEnvironment();
  env.cookies.set('user', 'invalid JSON');
  const { readCachedEmployee, employeeFromStatus, storeEmployee } = env.load(
    'src/lib/auth-storage.ts',
  );
  assert.equal(readCachedEmployee(), null);
  const employee = employeeFromStatus(
    {
      status: 'ok',
      user: { sub: 'employee-1', username: 'worker', login_type: 'employee' },
    },
    null,
  );
  assert.equal(employee.employee_id, 'employee-1');
  storeEmployee({ ...employee, password: 'never-store' });
  assert.equal(JSON.parse(env.cookies.get('user')).password, undefined);
  assert.deepEqual(env.removedKeys, ['permissions']);
});

test('settings updates reject missing response data instead of reporting false success', async () => {
  const load = sourceLoader({
    '@/lib/axios': { patch: async () => ({ data: { data: [] } }) },
  });
  const SettingsModel = load('src/models/settings.ts').default;
  await assert.rejects(
    new SettingsModel().updateSettings({ setting_id: 'settings-1' }),
    /ไม่ได้ส่งข้อมูล/,
  );
});

test('TASK-0466: a 401 for the old session while its replacement is on the way does not sign out', async () => {
  const env = browserEnvironment();
  const client = env.load('src/lib/axios.ts').default;
  const { session } = env.load('src/lib/auth-storage.ts');
  const call = () => assert.rejects(client.get('/product', { adapter: rejectedResponse(401, {}) }));
  session.changing = true;
  await call();
  assert.deepEqual(env.events, []);
  session.changing = false;
  await call();
  assert.deepEqual(env.events, ['auth:session-expired']);
});

test('TASK-0467: what the employee asked for goes again after they sign in; a page refreshing itself gives up', async () => {
  const env = browserEnvironment();
  const client = env.load('src/lib/axios.ts').default;
  const { session, activity, endExpiry } = env.load('src/lib/auth-storage.ts');
  const sent = [];
  const send = (url, over = false) => {
    let refuse = true;
    return client.post(url, { name: 'ร่าง' }, {
      adapter: async (config) => {
        sent.push([url, config.data, config.headers['X-Background']]);
        if (!refuse) return { status: 200, data: 'ok', config, headers: {}, statusText: 'OK' };
        refuse = over;
        // As the page does when it is told.
        session.expired = true;
        return rejectedResponse(401, {})(config);
      },
    });
  };
  const settled = () => new Promise((done) => setTimeout(done, 5));

  const save = send('/supplier');
  await settled();
  assert.equal(sent.length, 1);
  endExpiry(true);
  assert.equal((await save).data, 'ok');
  assert.deepEqual(sent, [['/supplier', '{"name":"ร่าง"}', undefined], ['/supplier', '{"name":"ร่าง"}', undefined]]);

  // Signed out instead: the refusal is the answer.
  const left = assert.rejects(send('/supplier'), (error) => error.response.status === 401);
  await settled();
  endExpiry(false);
  await left;

  await assert.rejects(send('/auth/status', true));

  sent.length = 0;
  activity.lastInput = 0;
  session.expired = false;
  await assert.rejects(send('/dashboard/summary', true));
  assert.equal(sent.length, 1);
  await assert.rejects(send('/dashboard/summary', true));
  assert.equal(sent.length, 1, 'nothing is sent under the cover');
  // Except the question whether somebody signed in again in another tab.
  await assert.rejects(send('/auth/status', true));
  assert.deepEqual(sent.map(([url, , background]) => [url, background]), [['/dashboard/summary', '1'], ['/auth/status', '1']]);
});

test('TASK-0467: a loop one employee started sends nothing once someone else is signed in', async () => {
  const user = (id) => JSON.stringify({ employee_id: id, employee_username: 'u' + id });
  // Somebody signs in while the first delete is held; the loop lets each refusal go by, as the
  // product page does. On the sign-in page openSession says so; in another tab only the cookie does.
  for (const announced of [true, false]) {
    const env = browserEnvironment();
    const client = env.load('src/lib/axios.ts').default;
    const { session, endExpiry } = env.load('src/lib/auth-storage.ts');
    const sent = [];
    const adapter = async (config) => {
      sent.push(config.url);
      if (sent.length > 1) return { status: 200, data: 'ok', config, headers: {}, statusText: 'OK' };
      session.expired = true;
      return rejectedResponse(401, {})(config);
    };
    session.owner = '1';
    env.cookies.set('user', user('1'));
    const loop = (async () => {
      let failed = 0;
      for (const id of ['a', 'b', 'c']) await client.delete('/product/' + id, { adapter }).catch(() => failed++);
      return failed;
    })();
    await new Promise((done) => setTimeout(done, 5));
    // Announced, the page stays shut even when the cookie no longer names anybody.
    if (announced) env.cookies.clear();
    else env.cookies.set('user', user('2'));
    session.leaving = announced;
    endExpiry(false);
    assert.equal(await loop, 3);
    assert.deepEqual(sent, ['/product/a']);
    assert.deepEqual([...new Set(env.events)], ['auth:session-expired', ...(announced ? [] : ['auth:other-employee'])]);

    // Signing in and out are the two things that are right for whoever is signed in.
    for (const url of ['/auth/employee-login', '/auth/employee-login/verify', '/auth/logout']) await client.post(url, {}, { adapter });
    assert.equal(sent.length, 4);
  }
});

test('TASK-0467: while a session or a sign-in is on its way, another one in the shared cookie only holds requests back', async () => {
  const env = browserEnvironment();
  const client = env.load('src/lib/axios.ts').default;
  const { session } = env.load('src/lib/auth-storage.ts');
  env.cookies.set('user', JSON.stringify({ employee_id: '2', employee_username: 'u2' }));
  session.owner = '1';
  const refusedQuietly = () => assert.rejects(client.get('/auth/status', { adapter: async () => assert.fail('sent') }), { code: 'ERR_CANCELED' });
  session.changing = true;
  await refusedQuietly();
  // The recovery codes may be on screen: leaving now would lose them.
  Object.assign(session, { changing: false, signingIn: true });
  await refusedQuietly();
  assert.deepEqual(env.events, []);
  session.signingIn = false;
  await refusedQuietly();
  assert.deepEqual(env.events, ['auth:other-employee']);

  // Another tab on the sign-in page takes the name away: that is not somebody else.
  env.cookies.clear();
  const answer = await client.get('/product', { adapter: async (config) => ({ status: 200, data: 'ok', config, headers: {}, statusText: 'OK' }) });
  assert.equal(answer.data, 'ok');
});
