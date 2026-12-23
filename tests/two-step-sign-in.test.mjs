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
    './components/login-steps': { CodeStep: 'CodeStep', ScanStep: 'ScanStep', RecoveryStep: 'RecoveryStep' },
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
const typed = (value) => ({ target: { value } });
const event = { preventDefault() {} };

const signIn = async (page) => {
  page.one('form').onSubmit(event);
  await settle();
};
const title = (page) => text(page.one('h1').children);

test('the first sign-in opens the session only after the recovery codes are kept', async () => {
  const opened = [];
  const session = { access_token: 'token', recovery_codes: ['aaaa-bbbb'] };
  const page = mount('src/app/login/page.tsx', {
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
  assert.deepEqual(page.pushed, ['/']);
  assert.deepEqual(page.toasts, []);
});

test('a later sign-in asks for a code only; a recovery code says how many are left', async () => {
  const answers = [{ access_token: 'token', recovery_codes_left: 1 }];
  const page = mount('src/app/login/page.tsx', {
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
  const page = mount('src/app/login/page.tsx', {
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
  const page = mount('src/app/login/page.tsx', {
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
  answer({ access_token: 'token' });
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

test('a new device keeps this session: the new token is stored, and a late 401 in between does not sign out', async () => {
  const cookies = new Map([['token', 'old'], ['user', JSON.stringify({ employee_id: '1', employee_username: 'worker' })]]);
  let answer, asked = 0;
  const page = mount('src/contexts/AuthContext.tsx', {
    pick: 'AuthProvider',
    api: {
      getStatus: async () => { asked++; return { status: 'ok', user: { login_type: 'employee', sub: '1', username: 'worker' } }; },
      confirmAuthenticatorChange: () => new Promise((done, fail) => { answer = { done, fail }; }),
    },
    mocks: { 'js-cookie': { get: (key) => cookies.get(key), set: (key, value) => cookies.set(key, value), remove: (key) => cookies.delete(key) } },
    globals: { window: { addEventListener() {}, removeEventListener() {} }, localStorage: { removeItem() {} } },
  });
  await settle();
  const { tokenChange } = page.load('src/lib/auth-storage.ts');
  const change = () => page.one('Provider').value.confirmAuthenticatorChange('123456');

  const refusal = assert.rejects(change());
  answer.fail(refused(400, 'รหัสไม่ถูกต้อง'));
  await refusal;
  assert.deepEqual([cookies.get('token'), tokenChange.pending], ['old', false]);

  const changed = change();
  assert.equal(tokenChange.pending, true);
  answer.done({ access_token: 'new' });
  await changed;
  assert.deepEqual([cookies.get('token'), tokenChange.pending], ['new', false]);

  // Signed in as someone else in another tab while this one waited: theirs stays.
  const late = change();
  cookies.set('token', 'theirs');
  answer.done({ access_token: 'mine' });
  await late;
  assert.equal(cookies.get('token'), 'theirs');

  // The session itself was over: its status is asked for again, which signs out.
  asked = 0;
  const over = assert.rejects(change());
  answer.fail(refused(401, 'หมดเวลา'));
  await over;
  assert.equal(asked, 1);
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
