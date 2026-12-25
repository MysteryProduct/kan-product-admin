import { test } from 'node:test';
import assert from 'node:assert/strict';
import { find, settle, text } from './list-page-harness.mjs';
import sourceLoader from './load-source.mjs';

// TASK-0466: the sign-in page and the account dialog called as functions, their state in a list and
// their children left as names; what a screen reader and the keyboard meet is checked in a browser.
const jsx = (type, props, key) => ({ type, key, props: props ?? {} });
const refused = (status, message) => Object.assign(new Error(message), { isAxiosError: true, response: { status } });

function mount(file, { api = {}, auth = {}, props = {}, pick = 'default', mocks = {}, globals = {}, device = {} } = {}) {
  const state = [], ran = [], toasts = [], pushed = [];
  let at = 0, effectAt = 0;
  const react = {
    useState: (initial) => {
      const i = at++;
      if (!(i in state)) state[i] = typeof initial === 'function' ? initial() : initial;
      return [state[i], (next) => { state[i] = typeof next === 'function' ? next(state[i]) : next; }];
    },
    useRef: (current) => (state[at++] ??= { current }),
    useId: () => 'id',
    createContext: () => ({ Provider: 'Provider' }),
    useCallback: (run) => (state[at++] ??= run),
    useEffect: (run, deps = [{}]) => {
      const before = ran[effectAt];
      if (!before || deps.some((value, i) => value !== before.deps[i])) {
        before?.end?.();
        ran[effectAt] = { deps, end: run() };
      }
      effectAt++;
    },
  };
  react.default = react;
  const named = (name, rest = {}) => ({ __esModule: true, default: name, ...rest });
  const load = sourceLoader({
    react,
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'fragment' },
    'next/navigation': { useRouter: () => ({ push: (path) => pushed.push(path) }) },
    'next/image': named('Image'),
    axios: { __esModule: true, default: { isAxiosError: (error) => !!error?.isAxiosError } },
    '@/components/Toast': { useToast: () => (toast) => toasts.push(toast) },
    '@/components/Modal': named('Modal'),
    '@/components/LoadErrorBanner': named('Banner', { loadErrorText: (what, error) => error.message }),
    '@/components/second-factor/AuthenticatorKey': named('AuthenticatorKey'),
    '@/components/second-factor/RecoveryCodes': named('RecoveryCodes'),
    '@simplewebauthn/browser': {
      browserSupportsWebAuthn: () => true,
      WebAuthnAbortService: { cancelCeremony() {} },
      WebAuthnError: class extends Error {},
      ...device,
    },
    './login-steps': { CodeStep: 'CodeStep', PasskeyStep: 'PasskeyStep', ScanStep: 'ScanStep', RecoveryStep: 'RecoveryStep' },
    '@/contexts/AuthContext': { useAuth: () => ({ user: { employee_username: 'worker' }, ...auth }) },
    '@/models/auth-model': named(class { constructor() { Object.assign(this, api); } }),
    ...mocks,
  }, { Error, requestAnimationFrame: (run) => run(), ...globals });
  const Component = load(file)[pick];
  const draw = () => { at = 0; effectAt = 0; return Component(props); };
  const one = (type) => find(draw(), (node) => node.type === type)[0]?.props;
  draw();
  return { draw, one, toasts, pushed, load };
}
const CARD = 'src/app/login/components/sign-in-card.tsx';
const typed = (value) => ({ target: { value } });
const event = { preventDefault() {} };

const signIn = async (page) => {
  page.one('form').onSubmit(event);
  await settle();
};
const title = (page) => text(page.one('h1').children);

test('the first sign-in opens the session only after the recovery codes are kept', async () => {
  const opened = [];
  const session = { recovery_codes: ['aaaa-bbbb'], data: { employee_id: '2', employee_username: 'new' } };
  const cookies = new Map();
  let entered = 0;
  const page = mount(CARD, {
    props: { onEntered: () => { entered++; } },
    api: {
      getLogin: async () => ({ next_step: 'enroll', step_token: 'step' }),
      startEnrollment: async () => ({ secret: 'KEY', otpauth_uri: 'otpauth://x' }),
      confirmEnrollment: async (token, code) => { assert.deepEqual([token, code], ['step', '123456']); return session; },
    },
    auth: { openSession: (response) => opened.push(response) },
    mocks: { 'js-cookie': { get: (key) => cookies.get(key), set: (key, value) => cookies.set(key, value), remove: (key) => cookies.delete(key) } },
  });
  await signIn(page);
  assert.equal(title(page), 'สแกนด้วยแอปยืนยันตัวตน');
  page.one('ScanStep').onNext();
  assert.equal(title(page), 'กรอกรหัสจากแอป');
  page.one('CodeStep').onSubmit('123456');
  await settle();
  assert.equal(title(page), 'เก็บรหัสสำรอง');
  // Pages other tabs left open for someone else know from the first moment whose cookie it is.
  assert.equal(JSON.parse(cookies.get('user')).employee_id, '2');
  assert.deepEqual([...page.one('RecoveryStep').codes], session.recovery_codes);
  assert.deepEqual(opened, []);
  page.one('RecoveryStep').onEnter();
  assert.deepEqual(opened, [session]);
  assert.equal(entered, 1);
  assert.deepEqual(page.toasts, []);
});

test('a later sign-in asks for a code only; a recovery code says how many are left', async () => {
  const answers = [{ recovery_codes_left: 1 }];
  const page = mount(CARD, {
    api: { getLogin: async () => ({ next_step: 'verify', step_token: 'step' }), verifySecondStep: async () => answers.pop() },
    auth: { openSession() {} },
  });
  await signIn(page);
  assert.equal(title(page), 'ยืนยันตัวตน');
  assert.equal(page.one('CodeStep').recovery, true);
  page.one('CodeStep').onSubmit('aaaa-bbbb');
  await settle();
  assert.deepEqual(page.toasts.map((toast) => toast.message), ['เหลือรหัสสำรอง 1 รหัส']);
});

test('a wrong code keeps the step; a step that ran out goes back to the password and says why', async () => {
  let failure = refused(400, 'รหัสไม่ถูกต้องหรือใช้ไปแล้ว รอรหัสใหม่');
  const page = mount(CARD, {
    api: {
      getLogin: async () => ({ next_step: 'verify', step_token: 'step' }),
      verifySecondStep: async () => { throw failure; },
    },
  });
  await signIn(page);
  page.one('CodeStep').onSubmit('111111');
  await settle();
  assert.equal(page.one('CodeStep').error.text, 'รหัสไม่ถูกต้องหรือใช้ไปแล้ว รอรหัสใหม่');
  failure = refused(401, 'หมดเวลา กรุณาเข้าสู่ระบบใหม่');
  page.one('CodeStep').onSubmit('111111');
  await settle();
  assert.equal(title(page), 'เข้าสู่ระบบ');
  const alert = find(page.draw(), (node) => node.props.role === 'alert')[0];
  assert.equal(text(alert), 'หมดเวลา กรุณาเข้าสู่ระบบใหม่');
});

const DIALOG = 'src/components/layout/SecondFactorModal.tsx';
const status = { enabled_at: '2026-12-23T03:00:00Z', recovery_codes_left: 8, passkeys: [] };
const press = (node, label) => find(node, (item) => item.type === 'button' && text(item) === label)[0].props.onClick();
const within = (page) => [page.one('Modal').children, page.one('Modal').footer];
const field = (page) => find(within(page), (node) => typeof node.type === 'function' && 'kind' in node.props)[0].props;
const submit = async (page) => {
  find(within(page), (node) => node.type === 'form')[0].props.onSubmit(event);
  await settle();
};
const identify = async (page, label) => {
  await settle();
  press(within(page), label);
  find(within(page), (node) => node.props.type === 'password')[0].props.onChange(typed('pw'));
  field(page).onChange('123456');
  await submit(page);
};

test('no change to the second step is sent without a password and a full code', async () => {
  const sent = [];
  const page = mount(DIALOG, { api: { getSecondFactor: async () => status, clearSecondFactor: async (proof) => sent.push(proof) } });
  await settle();
  // The first view leaves the focus to the Modal, which gives it back to the opener on closing.
  const body = () => find(page.draw(), (node) => 'replaces' in node.props)[0].props.replaces;
  assert.equal(body(), false);
  press(within(page), 'ล้าง');
  assert.equal(body(), true);
  await submit(page);
  find(within(page), (node) => node.props.type === 'password')[0].props.onChange(typed('pw'));
  field(page).onChange('123');
  await submit(page);
  assert.equal(field(page).error.text, 'กรอกตัวเลข 6 หลักจากแอป');
  assert.deepEqual(sent, []);
});

test('clearing tells the caller to leave only after the API agrees', async () => {
  let refuse = true, left = 0;
  const page = mount(DIALOG, {
    api: { getSecondFactor: async () => status, clearSecondFactor: async () => { if (refuse) throw refused(400, 'รหัสผ่านหรือรหัสยืนยันไม่ถูกต้อง'); } },
    props: { onCleared: () => { left++; } },
  });
  await identify(page, 'ล้าง');
  assert.equal(left, 0);
  assert.equal(text(find(within(page), (node) => node.props.role === 'alert')[0]), 'รหัสผ่านหรือรหัสยืนยันไม่ถูกต้อง');
  refuse = false;
  await submit(page);
  assert.equal(left, 1);
});

test('a new device whose key ran out starts again with the reason; one that is confirmed is reported', async () => {
  let failure = refused(409, 'หมดเวลาตั้งค่า กรุณาเริ่มใหม่'), changed = 0;
  const page = mount(DIALOG, {
    api: { getSecondFactor: async () => status, startAuthenticatorChange: async () => ({ secret: 'KEY', otpauth_uri: 'otpauth://x' }) },
    auth: { confirmAuthenticatorChange: async () => { if (failure) throw failure; } },
    props: { onChanged: () => { changed++; } },
  });
  const confirm = async () => {
    press(within(page), 'ถัดไป');
    field(page).onChange('654321');
    await submit(page);
  };
  await identify(page, 'เปลี่ยนเครื่อง');
  assert.equal(page.one('Modal').title, 'สแกนด้วยเครื่องใหม่');
  await confirm();
  assert.equal(page.one('Modal').title, 'เปลี่ยนเครื่อง');
  assert.equal(text(find(within(page), (node) => node.props.role === 'alert')[0]), 'หมดเวลาตั้งค่า กรุณาเริ่มใหม่');
  assert.equal(changed, 0);
  failure = null;
  find(within(page), (node) => node.props.type === 'password')[0].props.onChange(typed('pw'));
  field(page).onChange('123456');
  await submit(page);
  await confirm();
  assert.equal(changed, 1);
});

test('renewed recovery codes close by Esc or the backdrop never, by the button only once kept', async () => {
  let closed = 0;
  const page = mount(DIALOG, { api: { getSecondFactor: async () => status, renewRecoveryCodes: async () => ['cccc-dddd'] }, props: { onClose: () => { closed++; } } });
  await identify(page, 'สร้างชุดใหม่');
  const { closeOnEscape, closeOnBackdrop } = page.one('Modal');
  assert.deepEqual([closeOnEscape, closeOnBackdrop], [false, false]);
  const done = () => find(within(page), (node) => node.type === 'button' && text(node) === 'เสร็จ')[0].props.disabled;
  assert.equal(done(), true);
  // The × says what is missing instead of throwing the codes away.
  page.one('Modal').onClose();
  assert.equal(closed, 0);
  assert.match(text(find(within(page), (node) => node.props.role === 'alert')[0]), /เก็บรหัสก่อน/);
  find(within(page), (node) => node.type === 'RecoveryCodes')[0].props.onKept(true);
  assert.equal(find(within(page), (node) => node.props.role === 'alert').length, 0);
  assert.equal(done(), false);
  page.one('Modal').onClose();
  assert.equal(closed, 1);
});

test('a code is sent once, while it is checked and after it opened the session; the password does not stay', async () => {
  let answer, sent = 0;
  const page = mount(CARD, {
    api: {
      getLogin: async () => ({ next_step: 'verify', step_token: 'step' }),
      verifySecondStep: () => { sent++; return new Promise((done) => { answer = done; }); },
    },
    auth: { openSession() {} },
  });
  const password = () => find(page.draw(), (node) => node.props.type === 'password')[0].props;
  password().onChange(typed('pw'));
  assert.equal(password().value, 'pw');
  await signIn(page);
  page.one('CodeStep').onSubmit('111111');
  page.one('CodeStep').onSubmit('111111');
  answer({});
  await settle();
  page.one('CodeStep').onSubmit('111111');
  assert.equal(sent, 1);
  assert.equal(page.one('CodeStep').pending, true);
  page.one('CodeStep').onBack();
  assert.equal(password().value, '');
});

test('the account dialog sends once and cannot be closed while it waits', async () => {
  let answer, sent = 0, closed = 0;
  const page = mount(DIALOG, {
    api: { getSecondFactor: async () => status, clearSecondFactor: () => { sent++; return new Promise((done) => { answer = done; }); } },
    props: { onClose: () => { closed++; }, onCleared() {} },
  });
  await identify(page, 'ล้าง');
  await submit(page);
  page.one('Modal').onClose();
  assert.deepEqual([sent, closed, page.one('Modal').closeOnEscape], [1, 0, false]);
  answer();
  await settle();
});

const STEPS = 'src/app/login/components/login-steps.tsx';

test('the code step checks the code before sending it, for the app and for a recovery code', () => {
  const sent = [], errors = [];
  const page = mount(STEPS, { pick: 'CodeStep', props: { recovery: true, onSubmit: (code) => sent.push(code), onError: (error) => errors.push(error?.text ?? null) } });
  const code = () => find(page.draw(), (node) => typeof node.type === 'function' && 'kind' in node.props)[0].props;
  const send = (value) => { code().onChange(value); page.one('form').onSubmit(event); };
  send('123');
  send('123456');
  press(page.draw(), 'ใช้รหัสสำรอง');
  assert.deepEqual([code().kind, code().value], ['recovery', '']);
  send('aaaa');
  send('aaaa-bbbb');
  assert.deepEqual(sent, ['123456', 'aaaa-bbbb']);
  assert.deepEqual(errors, ['กรอกตัวเลข 6 หลักจากแอป', null, 'กรอกรหัสสำรอง 8 ตัว']);
});

test('the way in after the recovery codes opens only once they are marked as kept', () => {
  const page = mount(STEPS, { pick: 'RecoveryStep', props: { codes: ['aaaa-bbbb'], username: 'worker' } });
  assert.equal(page.one('button').disabled, true);
  page.one('RecoveryCodes').onKept(true);
  assert.equal(page.one('button').disabled, false);
});

test('a click on six filled boxes selects them, so the next code replaces the old one', () => {
  const clicked = (value) => {
    let selected = 0;
    mount('src/components/second-factor/CodeField.tsx', { props: { kind: 'app', value, onChange() {} } })
      .one('input').onClick({ currentTarget: { select: () => { selected++; } } });
    return selected;
  };
  assert.deepEqual([clicked('123456'), clicked('123')], [1, 0]);
});

const WORKER = { employee_id: '1', employee_username: 'worker' };
/** The provider signed in as WORKER, with the window it listens on. */
async function provider(api = {}, signedIn = true) {
  const page = { now: () => mounted.one('Provider').value };
  const cookies = new Map(signedIn ? [['user', JSON.stringify(WORKER)]] : []);
  const events = [], heard = {}, moved = [], asked = { status: 0, logout: 0 };
  const status = { status: 'ok', user: { login_type: 'employee', sub: '1', username: 'worker' } };
  const mounted = mount('src/contexts/AuthContext.tsx', {
    pick: 'AuthProvider',
    api: {
      getStatus: async () => { asked.status++; return status; },
      logout: async () => { asked.logout++; },
      ...api,
    },
    mocks: { 'react-dom': { flushSync: (run) => run() }, 'js-cookie': { get: (key) => cookies.get(key), set: (key, value) => cookies.set(key, value), remove: (key) => cookies.delete(key) } },
    globals: {
      window: {
        addEventListener: (type, run) => { heard[type] = run; }, removeEventListener() {},
        dispatchEvent: (event) => events.push(event.type),
        location: { assign: (path) => moved.push([path, page.now().user]), reload: () => moved.push(['reload']) },
      },
      localStorage: { removeItem() {} },
    },
  });
  await settle();
  return Object.assign(page, { cookies, heard, moved, asked, status, events, ...mounted.load('src/lib/auth-storage.ts') });
}

test('a new device keeps this session, and a late 401 in between does not sign out', async () => {
  let answer;
  const page = await provider({ confirmAuthenticatorChange: () => new Promise((done, fail) => { answer = { done, fail }; }) });
  const { session, cookies, asked } = page;
  const change = () => page.now().confirmAuthenticatorChange('123456');
  const first = session.version;

  const refusal = assert.rejects(change());
  answer.fail(refused(400, 'รหัสไม่ถูกต้อง'));
  await refusal;
  assert.deepEqual([session.version, session.changing], [first, false]);

  const changed = change();
  assert.equal(session.changing, true);
  answer.done();
  await changed;
  assert.deepEqual([session.version, session.changing, asked.logout], [first + 1, false, 0]);

  // Signed out in another tab while this one waited: the cookie that came with the answer goes too.
  const late = change();
  cookies.delete('user');
  answer.done();
  await late;
  assert.equal(asked.logout, 1);
  assert.equal(page.now().user, null);
});

test('a change that worked is not reported as failed when the sign-out after it fails', async () => {
  const page = await provider({ logout: async () => { throw new Error('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้'); }, changePassword: async () => page.cookies.clear() });
  await page.now().changePassword('a', 'b');
  assert.equal(page.now().user, null);
});

test('a change refused because the session was over asks for its status, which shows the sign-in', async () => {
  const page = await provider({ confirmAuthenticatorChange: async () => { throw refused(401, 'หมดเวลา'); } });
  page.asked.status = 0;
  await assert.rejects(page.now().confirmAuthenticatorChange('123456'));
  assert.equal(page.asked.status, 1);
});

test('TASK-0467: a session that runs out keeps its page and employee until they sign in again', async () => {
  const page = await provider();
  page.heard['auth:session-expired']();
  assert.deepEqual([page.now().isExpired, page.now().user.employee_id, page.now().isAuthenticated], [true, '1', true]);

  // Between the password and the end of the sign-in the cookie may work already; the cover stays.
  page.session.signingIn = true;
  page.heard.focus();
  await settle();
  assert.equal(page.now().isExpired, true);
  page.session.signingIn = false;

  const { version } = page.session;
  const waiting = page.untilSignedIn();
  page.now().openSession({ data: WORKER, permissions: [] });
  assert.equal(page.now().isExpired, false);
  // What the old session still has on its way belongs to the past; what was held goes again.
  assert.equal(page.session.version, version + 1);
  assert.equal(await waiting, true);
  assert.deepEqual(page.events, ['auth:session-resumed']);

  // Back to the sign-in page, where anyone can sign in: what the first one asked for is dropped.
  page.heard['auth:session-expired']();
  const theirs = page.untilSignedIn();
  page.now().openSession({ data: { ...WORKER, employee_id: '2' }, permissions: [] });
  assert.equal(await theirs, false);
  // Only a new page is theirs; until it is there, this one shows and asks nothing.
  assert.deepEqual([page.moved, page.now().user, page.now().isLoading, page.session.leaving, page.events.length], [[['/', null]], null, true, true, 1]);
  assert.equal(JSON.parse(page.cookies.get('user')).employee_id, '2');
  page.asked.status = 0;
  page.heard.focus();
  await settle();
  assert.deepEqual([page.asked.status, page.now().isLoading], [0, true]);
  page.heard.pageshow({ persisted: true });
  assert.deepEqual(page.moved.at(-1), ['reload']);
});

test('TASK-0467: the sign-in page moves on itself, unless a new page is already on its way', () => {
  const page = mount('src/app/login/page.tsx', { mocks: { './components/sign-in-card': { __esModule: true, default: 'SignInCard' } } });
  page.one('SignInCard').onEntered();
  page.load('src/lib/auth-storage.ts').session.leaving = true;
  page.one('SignInCard').onEntered();
  assert.deepEqual(page.pushed, ['/']);
});

test('TASK-0467: a page belongs to whoever signed in on its own sign-in page', async () => {
  const page = await provider({}, false);
  assert.deepEqual([page.now().user, page.session.owner], [null, null]);
  page.now().openSession({ data: WORKER, permissions: [] });
  assert.deepEqual([page.session.owner, page.moved.length], ['1', 0]);
  await page.now().logout();
  page.now().openSession({ data: { ...WORKER, employee_id: '2' }, permissions: [] });
  assert.deepEqual(page.moved, [['/', null]]);
});

test('TASK-0467: after signing out the page still belongs to that employee, until it is loaded again', async () => {
  const page = await provider();
  await page.now().logout();
  page.now().openSession({ data: WORKER, permissions: [] });
  assert.deepEqual([page.now().user.employee_id, page.moved.length], ['1', 0]);
  page.heard.pageshow({ persisted: true });
  await page.now().logout();
  page.now().openSession({ data: { ...WORKER, employee_id: '2' }, permissions: [] });
  assert.deepEqual(page.moved, [['/', null]]);
  // A request that noticed first says the same.
  const other = await provider();
  other.heard['auth:other-employee']();
  assert.deepEqual([other.moved, other.session.leaving], [[['/', null]], true]);
});

test('TASK-0467: another tab that lost the session does not take this page with it', async () => {
  const page = await provider();
  // A tab opened after the session died goes to the sign-in and clears the name both share.
  page.cookies.clear();
  page.heard.focus();
  await settle();
  assert.deepEqual([page.now().user.employee_id, page.asked.status], ['1', 2]);
  page.heard['auth:session-expired']();
  page.cookies.clear();
  page.heard.focus();
  await settle();
  // The API says it is open again, so the same employee has signed in over there.
  assert.deepEqual([page.now().user.employee_id, page.now().isExpired], ['1', false]);

  // Leaving from the cover answers what waited, so nothing hangs.
  page.heard['auth:session-expired']();
  const waiting = page.untilSignedIn();
  await page.now().logout();
  assert.equal(await waiting, false);
});

test('TASK-0467: a sign-in in another tab uncovers the page for the same employee and drops it for another', async () => {
  const page = await provider();
  page.heard['auth:session-expired']();
  page.heard.focus();
  await settle();
  assert.deepEqual([page.now().isExpired, page.moved.length], [false, 0]);
  page.status.user.sub = '2';
  page.heard.focus();
  await settle();
  // Taken down before the move: a form asking to stay would be sent as the second one.
  assert.deepEqual(page.moved, [['/', null]]);
});

test('TASK-0467: signing out ends the session at the API first, and says so when it could not', async () => {
  let fail = true;
  const page = await provider({ logout: async () => { if (fail) throw new Error('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้'); } });
  await assert.rejects(page.now().logout());
  assert.equal(page.now().user.employee_id, '1');
  fail = false;
  await page.now().logout();
  assert.equal(page.now().user, null);
  assert.equal(page.cookies.size, 0);
});

test('TASK-0467: typing for long without a request still counts as using Admin', async () => {
  const page = await provider();
  page.asked.status = 0;
  page.heard.keydown();
  assert.equal(page.asked.status, 0);
  page.activity.lastInput = 0;
  page.activity.lastSent -= 5 * 60_000 + 1;
  page.heard.keydown();
  assert.equal(page.asked.status, 1);
  assert.ok(Date.now() - page.activity.lastInput < 1000);
});

test('TASK-0467: signing in again over an open page is for that employee only', async () => {
  const sent = [];
  let left = 0;
  const page = mount(CARD, {
    api: { getLogin: async (body) => { sent.push(body); throw refused(401, 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง'); } },
    props: { returning: { ...WORKER, employee_firstname: 'สมศรี' }, onLeave: async () => { left++; } },
  });
  assert.equal(title(page), 'หมดเวลาใช้งาน');
  assert.equal(find(page.draw(), (node) => node.props.id === 'login-username').length, 0);
  find(page.draw(), (node) => node.props.type === 'password')[0].props.onChange(typed('pw'));
  await signIn(page);
  assert.deepEqual(sent.map((body) => ({ ...body })), [{ username: 'worker', password: 'pw' }]);
  assert.equal(title(page), 'หมดเวลาใช้งาน');
  press(page.draw(), 'ออกจากระบบ (งานที่ค้างจะหาย)');
  await settle();
  assert.equal(left, 1);
});

test('the account dialog belongs to one employee, and a row with no commands has no menu button', () => {
  const card = mount('src/components/layout/SidebarUser.tsx', {
    auth: { user: { employee_id: '7', employee_username: 'worker' }, logout() {} },
    mocks: {
      '@/components/RowMenu': { __esModule: true, default: 'RowMenu' },
      '@/components/ActionResultDialog': { __esModule: true, default: 'ActionResultDialog' },
      '@/components/layout/ChangePasswordModal': { __esModule: true, default: 'ChangePasswordModal' },
      '@/components/layout/SecondFactorModal': { __esModule: true, default: 'SecondFactorModal' },
    },
  });
  card.one('RowMenu').items.find((item) => item.label === 'ยืนยันตัวตนสองขั้น').onSelect();
  assert.equal(find(card.draw(), (node) => node.type === 'SecondFactorModal')[0].key, '7');

  const menu = (items) => mount('src/components/RowMenu.tsx', { props: { label: 'จัดการ', items }, mocks: { '@/components/Popover': { __esModule: true, default: 'Popover' } } }).draw();
  assert.equal(menu([]), null);
  assert.notEqual(menu([{ label: 'แก้ไข', onSelect() {} }]), null);
});

test('TASK-0467: the sign-in says when it is under way, so a working cookie does not end it early', async () => {
  const page = mount(CARD, { api: { getLogin: async () => ({ next_step: 'verify', step_token: 't' }) } });
  const { session } = page.load('src/lib/auth-storage.ts');
  assert.equal(session.signingIn, false);
  await signIn(page);
  page.draw();
  assert.equal(session.signingIn, true);
  page.one('CodeStep').onBack();
  page.draw();
  assert.equal(session.signingIn, false);
});

test('TASK-0467: signing out that failed is said, and stays on the page', async () => {
  const names = ['@/components/RowMenu', '@/components/ActionResultDialog', '@/components/layout/ChangePasswordModal', '@/components/layout/SecondFactorModal'];
  const card = mount('src/components/layout/SidebarUser.tsx', {
    auth: { logout: async () => { throw new Error('x'); } },
    mocks: Object.fromEntries(names.map((name) => [name, { __esModule: true, default: name.split('/').at(-1) }])),
  });
  card.one('RowMenu').items.find((item) => item.label === 'ออกจากระบบ').onSelect();
  await settle();
  assert.match(card.toasts[0].message, /ออกจากระบบไม่สำเร็จ/);
  assert.deepEqual(card.pushed, []);
});

test('TASK-0467: every page has the cover, inside the providers it reads', async () => {
  const named = (name) => ({ __esModule: true, default: name });
  const layout = mount('src/app/layout.tsx', {
    mocks: {
      'next/server': { connection: async () => {} },
      'next/font/google': { Geist_Mono: () => ({}), Noto_Sans_Thai: () => ({}) },
      './globals.css': {},
      '@/contexts/AuthContext': { AuthProvider: 'AuthProvider' },
      '@/contexts/ThemeContext': { ThemeProvider: 'ThemeProvider' },
      '@/components/Toast': { ToastProvider: 'ToastProvider' },
      '@/components/SessionExpiredDialog': named('Cover'),
    },
  });
  const auth = find(await layout.draw(), (node) => node.type === 'AuthProvider')[0];
  assert.equal(find(auth, (node) => node.type === 'Cover').length, 1);
});

test('TASK-0467: the cover opens over the page, keeps Escape, Tab and presses from it, and opens again when closed', () => {
  const heard = { window: {}, cover: {} };
  const hear = (into) => ({
    addEventListener: (type, run, capture) => { into[type] = { run, capture }; },
    removeEventListener: (type) => { delete into[type]; },
  });
  let shown = 0, end;
  const cover = { open: false, isConnected: true, showModal() { this.open = true; shown++; }, close() { this.open = false; }, querySelector: () => null, ...hear(heard.cover) };
  class KeyboardEvent { constructor(key) { this.key = key; this.done = []; } preventDefault() { this.done.push('prevent'); } stopPropagation() { this.done.push('stop'); } }
  const page = (auth, pathname = '/admin') => mount('src/components/SessionExpiredDialog.tsx', {
    auth,
    mocks: {
      react: { useRef: () => ({ current: cover }), useLayoutEffect: (run) => { end = run(); } },
      'next/navigation': { usePathname: () => pathname, useRouter: () => ({ push() {} }) },
      '@/app/login/components/sign-in-card': { __esModule: true, default: 'SignInCard' },
    },
    globals: { window: hear(heard.window), KeyboardEvent },
  }).draw();
  assert.equal(page({ isExpired: false }), null);
  assert.equal(page({ isExpired: true }, '/login'), null);
  const shell = page({ isExpired: true, user: WORKER });
  const dialog = shell.type(shell.props);
  assert.equal(find(dialog, (node) => node.type === 'SignInCard')[0].props.returning, WORKER);
  assert.equal(shown, 1);

  const press = (event, type = 'keydown') => { heard.window[type].run(event); return event.done; };
  // Before the listeners of the page, which sit on the document.
  assert.deepEqual([heard.window.keydown.capture, heard.window.mousedown.capture], [true, true]);
  assert.deepEqual(press(new KeyboardEvent('Escape')), ['prevent', 'stop']);
  assert.deepEqual(press(new KeyboardEvent('Tab')), ['stop']);
  assert.deepEqual(press(new KeyboardEvent('a')), []);
  const down = { done: [], stopPropagation() { this.done.push('stop'); } };
  assert.deepEqual(press(down, 'mousedown'), ['stop']);

  cover.open = false;
  heard.cover.close.run();
  assert.equal(shown, 2);
  end();
  assert.deepEqual([cover.open, Object.keys(heard.window), Object.keys(heard.cover)], [false, [], []]);
});

// ---- TASK-0488: passkeys. The library's calls are the device; what it answers is checked by the API. ----

const cancelled = () => Object.assign(new Error('NotAllowed'), { name: 'NotAllowedError' });
const withPasskey = { getLogin: async () => ({ next_step: 'verify', has_passkey: true, step_token: 'step' }) };

test('TASK-0488: after the password the device is asked by itself, and its answer opens the session', async () => {
  const sent = [], opened = [];
  const page = mount(CARD, {
    api: {
      ...withPasskey,
      askForPasskey: async (token) => ({ challenge: token }),
      verifyPasskey: async (token, passkey) => { sent.push([token, passkey]); return { data: WORKER }; },
    },
    auth: { openSession: (session) => opened.push(session) },
    device: { startAuthentication: async ({ optionsJSON }) => `signed ${optionsJSON.challenge}` },
  });
  await signIn(page);
  assert.deepEqual(sent, [['step', 'signed step']]);
  assert.equal(opened.length, 1);
  // Nothing more is sent while the next page is on its way.
  page.one('PasskeyStep').onAsk();
  await settle();
  assert.equal(sent.length, 1);
});

test('TASK-0488: a closed device window is a warning and can be tried again; a refusal by the API is an error', async () => {
  let answer = async () => { throw cancelled(); };
  const page = mount(CARD, {
    api: {
      ...withPasskey,
      askForPasskey: async () => ({}),
      verifyPasskey: async () => { throw refused(400, 'ยืนยันด้วย passkey ไม่สำเร็จ กรุณาลองใหม่'); },
    },
    device: { startAuthentication: () => answer() },
  });
  await signIn(page);
  assert.deepEqual({ ...page.one('PasskeyStep').error }, { text: 'ยังไม่ได้ยืนยัน ลองใหม่ หรือใช้รหัสสำรอง', warning: true });
  answer = async () => 'signed';
  page.one('PasskeyStep').onAsk();
  await settle();
  assert.deepEqual({ ...page.one('PasskeyStep').error }, { text: 'ยืนยันด้วย passkey ไม่สำเร็จ กรุณาลองใหม่', warning: false });
});

test('TASK-0488: leaving while the device waits closes its window, and a late answer signs nobody in', async () => {
  let late, closed = 0, sent = 0;
  const page = mount(CARD, {
    api: { ...withPasskey, askForPasskey: async () => ({}), verifyPasskey: async () => { sent++; }, verifySecondStep: async () => ({}) },
    auth: { openSession() {} },
    device: {
      startAuthentication: () => new Promise((done) => { late = done; }),
      WebAuthnAbortService: { cancelCeremony: () => { closed++; } },
    },
  });
  await signIn(page);
  assert.deepEqual([page.one('PasskeyStep').asking, page.one('PasskeyStep').pending], [true, true]);
  page.one('PasskeyStep').onRecovery();
  assert.equal(closed, 1);
  late('signed');
  await settle();
  assert.equal(sent, 0);
  assert.deepEqual([page.one('CodeStep').pending, page.one('CodeStep').error, page.one('CodeStep').recovery], [false, null, undefined]);
  assert.equal(typeof page.one('CodeStep').passkey.onUse, 'function');
});

test('TASK-0488: leaving before the question arrives never opens the device window', async () => {
  let question, opened = 0;
  const page = mount(CARD, {
    api: { ...withPasskey, askForPasskey: () => new Promise((done) => { question = done; }) },
    device: { startAuthentication: async () => { opened++; } },
  });
  await signIn(page);
  page.one('PasskeyStep').onBack();
  question({});
  await settle();
  assert.equal(opened, 0);
  assert.equal(title(page), 'เข้าสู่ระบบ');
  assert.equal(find(page.draw(), (node) => node.props.role === 'alert').length, 0);
});

test('TASK-0488: a browser without passkeys goes straight to a recovery code, never to an app code', async () => {
  const page = mount(CARD, { api: withPasskey, device: { browserSupportsWebAuthn: () => false } });
  await signIn(page);
  assert.equal(page.one('CodeStep').passkey.onUse, undefined);

  const step = mount(STEPS, { pick: 'CodeStep', props: { passkey: {}, onSubmit() {}, onError() {} } });
  assert.match(text(step.draw()), /เบราว์เซอร์นี้ใช้ passkey ไม่ได้/);
  assert.equal(find(step.draw(), (node) => typeof node.type === 'function' && 'kind' in node.props)[0].props.kind, 'recovery');
  assert.equal(find(step.draw(), (node) => node.type === 'button' && /แอป|passkey/.test(text(node))).length, 0);
});

const NOTEBOOK = { passkey_id: 'p1', passkey_name: 'โน้ตบุ๊ก', synced: false, created_at: '2026-12-25T03:00:00Z', last_used_at: null };
const owner = { ...status, passkeys: [NOTEBOOK] };
const banner = (page) => find(within(page), (node) => /ka-banner/.test(node.props.className ?? ''))[0];
const password = (page) => find(within(page), (node) => node.props.type === 'password')[0].props;
const windows = { navigator: { userAgent: 'Mozilla/5.0 (Windows NT 10.0)', maxTouchPoints: 0 } };

test('TASK-0488: the first passkey needs the password and a code, then a name', async () => {
  const sent = [];
  let make = async () => { throw cancelled(); };
  const page = mount(DIALOG, {
    globals: windows,
    api: {
      getSecondFactor: async () => status,
      startPasskey: async (proof) => { sent.push({ ...proof }); return { challenge: 'c' }; },
      addPasskey: async (name, passkey) => { sent.push([name, passkey]); return { ...status, passkeys: [NOTEBOOK] }; },
    },
    device: { startRegistration: ({ optionsJSON }) => make(optionsJSON) },
  });
  await identify(page, 'เพิ่ม');
  assert.deepEqual(sent, [{ password: 'pw', code: '123456' }]);
  const name = () => find(within(page), (node) => node.props.id === 'passkey_name')[0].props;
  assert.equal(name().value, 'คอมพิวเตอร์ Windows');
  name().onChange(typed('  '));
  await submit(page);
  assert.match(text(within(page)), /กรุณาตั้งชื่อ/);
  assert.equal(banner(page), undefined, 'the device is not asked for a passkey without a name');
  name().onChange(typed(' โน้ตบุ๊ก '));
  await submit(page);
  // Cancelled: nothing was sent, and the same question can be answered again.
  assert.match(banner(page).props.className, /warning/);
  make = async ({ challenge }) => `made for ${challenge}`;
  await submit(page);
  assert.deepEqual(sent[1], ['โน้ตบุ๊ก', 'made for c']);
  assert.equal(text(banner(page)), 'เพิ่ม passkey แล้ว');
  assert.match(text(within(page)), /มีอันเดียว ควรเพิ่มอีกเครื่องไว้สำรอง/);
});

test('TASK-0488: a new passkey the API refused starts again with a new question', async () => {
  const page = mount(DIALOG, {
    globals: windows,
    api: {
      getSecondFactor: async () => status,
      startPasskey: async () => ({}),
      addPasskey: async () => { throw refused(400, 'ยืนยันด้วย passkey ไม่สำเร็จ กรุณาลองใหม่'); },
    },
    device: { startRegistration: async () => 'made' },
  });
  await identify(page, 'เพิ่ม');
  await submit(page);
  assert.equal(page.one('Modal').title, 'เพิ่ม passkey');
  assert.equal(text(banner(page)), 'ยืนยันด้วย passkey ไม่สำเร็จ กรุณาลองใหม่');
});

test('TASK-0488: with a passkey every change is confirmed by the device or a recovery code, never the app', async () => {
  const proofs = [], removed = [];
  let left = [NOTEBOOK];
  const page = mount(DIALOG, {
    api: {
      getSecondFactor: async () => ({ ...status, passkeys: left }),
      askToConfirm: async () => ({ challenge: 'c' }),
      renewRecoveryCodes: async (proof) => { proofs.push({ ...proof }); throw refused(400, 'รหัสผ่านหรือรหัสยืนยันไม่ถูกต้อง'); },
    },
    auth: { removePasskey: async (id, proof) => { removed.push([id, { ...proof }]); left = []; } },
    device: { startAuthentication: async () => 'signed' },
  });
  await settle();
  press(within(page), 'สร้างชุดใหม่');
  await submit(page);
  // No password: the device is not asked for nothing.
  assert.deepEqual(proofs, []);
  password(page).onChange(typed('pw'));
  await submit(page);
  assert.deepEqual(proofs, [{ password: 'pw', passkey: 'signed' }]);
  assert.match(banner(page).props.className, /danger/);
  press(within(page), 'ใช้รหัสสำรอง');
  assert.equal(field(page).kind, 'recovery');
  assert.equal(field(page).autoFocus, true, 'the pressed button is gone, so the code field takes the focus');
  assert.equal(text(field(page).action), 'ใช้ passkey');
  let focused = 0;
  password(page).ref.current = { focus: () => { focused++; } };
  field(page).action.props.onClick();
  assert.equal(focused, 1, 'on the way back the password takes it');
  press(within(page), 'ยกเลิก');
  await settle();

  press(within(page), 'ลบ');
  assert.equal(page.one('Modal').description, 'เครื่องอื่นจะออกจากระบบ\nครั้งหน้าเข้าสู่ระบบด้วยรหัสจากแอป');
  password(page).onChange(typed('pw'));
  await submit(page);
  await settle();
  assert.deepEqual(removed, [['p1', { password: 'pw', passkey: 'signed' }]]);
  assert.equal(text(banner(page)), 'ลบ passkey แล้ว');
  press(within(page), 'เปลี่ยนเครื่อง');
  assert.equal(field(page).kind, 'app');
});

test('TASK-0488: the dialog can be closed while the device waits, and not once the answer is on its way', async () => {
  let signed, closed = 0;
  const page = mount(DIALOG, {
    api: { getSecondFactor: async () => owner, askToConfirm: async () => ({}), clearSecondFactor: () => new Promise(() => {}) },
    props: { onClose: () => { closed++; } },
    device: { startAuthentication: () => new Promise((done) => { signed = done; }) },
  });
  await settle();
  press(within(page), 'ล้าง');
  password(page).onChange(typed('pw'));
  await submit(page);
  assert.equal(page.one('Modal').closeOnEscape, true);
  page.one('Modal').onClose();
  assert.equal(closed, 1);
  signed('signed');
  await settle();
  page.one('Modal').onClose();
  assert.deepEqual([closed, page.one('Modal').closeOnEscape], [1, false]);
});

test('TASK-0488: a browser without passkeys offers no new one and confirms with a recovery code', async () => {
  const page = mount(DIALOG, { api: { getSecondFactor: async () => owner }, device: { browserSupportsWebAuthn: () => false } });
  await settle();
  assert.equal(find(within(page), (node) => node.type === 'button' && text(node) === 'เพิ่ม passkey').length, 0);
  press(within(page), 'ลบ');
  assert.equal(field(page).kind, 'recovery');
  assert.ok(!field(page).action);
});

test('TASK-0488: a new passkey gets the name of its device', () => {
  const { deviceName } = mount('src/lib/passkey.ts', { pick: 'canUsePasskeys' }).load('src/lib/passkey.ts');
  const names = [
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)', 5],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0],
    ['Mozilla/5.0 (Linux; Android 16)', 5],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 10],
    ['Mozilla/5.0 (X11; Linux x86_64)', 0],
  ].map(([userAgent, maxTouchPoints]) => deviceName({ userAgent, maxTouchPoints }));
  assert.deepEqual(names, ['iPhone', 'iPad', 'Mac', 'โทรศัพท์ Android', 'คอมพิวเตอร์ Windows', 'คอมพิวเตอร์']);
});
