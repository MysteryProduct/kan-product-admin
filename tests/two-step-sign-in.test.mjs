import { test } from 'node:test';
import assert from 'node:assert/strict';
import { find, settle, text } from './list-page-harness.mjs';
import sourceLoader from './load-source.mjs';

// TASK-0466: the sign-in page and the account dialog called as functions, their state in a list and
// their children left as names; what a screen reader and the keyboard meet is checked in a browser.
const jsx = (type, props, key) => ({ type, key, props: props ?? {} });
const refused = (status, message) => Object.assign(new Error(message), { isAxiosError: true, response: { status } });

function mount(file, { api = {}, auth = {}, props = {}, pick = 'default', mocks = {}, globals = {} } = {}) {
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
    useEffect: (run) => { if (!ran[effectAt]) { ran[effectAt] = true; run(); } effectAt++; },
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
    './login-steps': { CodeStep: 'CodeStep', ScanStep: 'ScanStep', RecoveryStep: 'RecoveryStep' },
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
  const session = { recovery_codes: ['aaaa-bbbb'] };
  let entered = 0;
  const page = mount(CARD, {
    props: { onEntered: () => { entered++; } },
    api: {
      getLogin: async () => ({ next_step: 'enroll', step_token: 'step' }),
      startEnrollment: async () => ({ secret: 'KEY', otpauth_uri: 'otpauth://x' }),
      confirmEnrollment: async (token, code) => { assert.deepEqual([token, code], ['step', '123456']); return session; },
    },
    auth: { openSession: (response) => opened.push(response) },
  });
  await signIn(page);
  assert.equal(title(page), 'สแกนด้วยแอปยืนยันตัวตน');
  page.one('ScanStep').onNext();
  assert.equal(title(page), 'กรอกรหัสจากแอป');
  page.one('CodeStep').onSubmit('123456');
  await settle();
  assert.equal(title(page), 'เก็บรหัสสำรอง');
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
const status = { enabled_at: '2026-12-23T03:00:00Z', recovery_codes_left: 8 };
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
  press(within(page), 'ล้าง');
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
async function provider(api = {}) {
  const cookies = new Map([['user', JSON.stringify(WORKER)]]);
  const heard = {}, moved = [], asked = { status: 0, logout: 0 };
  const status = { status: 'ok', user: { login_type: 'employee', sub: '1', username: 'worker' } };
  const page = mount('src/contexts/AuthContext.tsx', {
    pick: 'AuthProvider',
    api: {
      getStatus: async () => { asked.status++; return status; },
      logout: async () => { asked.logout++; },
      ...api,
    },
    mocks: { 'js-cookie': { get: (key) => cookies.get(key), set: (key, value) => cookies.set(key, value), remove: (key) => cookies.delete(key) } },
    globals: {
      window: { addEventListener: (type, run) => { heard[type] = run; }, removeEventListener() {}, location: { assign: (path) => moved.push(path) } },
      localStorage: { removeItem() {} },
    },
  });
  await settle();
  const { session, activity } = page.load('src/lib/auth-storage.ts');
  return { cookies, heard, moved, asked, status, session, activity, now: () => page.one('Provider').value };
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

  page.now().openSession({ data: WORKER, permissions: [] });
  assert.equal(page.now().isExpired, false);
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
  assert.deepEqual(page.moved, ['/']);
  assert.equal(page.now().user.employee_id, '1');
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
