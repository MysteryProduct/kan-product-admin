import { test } from 'node:test';
import assert from 'node:assert/strict';
import { find, settle, text } from './list-page-harness.mjs';
import sourceLoader from './load-source.mjs';

// TASK-0466: the sign-in page and the account dialog called as functions, their state in a list and
// their children left as names; what a screen reader and the keyboard meet is checked in a browser.
const jsx = (type, props) => ({ type, props: props ?? {} });
const refused = (status, message) => Object.assign(new Error(message), { isAxiosError: true, response: { status } });

function mount(file, { api = {}, auth = {}, props = {} } = {}) {
  const state = [], ran = [], toasts = [], pushed = [];
  let at = 0, effectAt = 0;
  const react = {
    useState: (initial) => {
      const i = at++;
      if (!(i in state)) state[i] = typeof initial === 'function' ? initial() : initial;
      return [state[i], (next) => { state[i] = typeof next === 'function' ? next(state[i]) : next; }];
    },
    useRef: (current) => (state[at++] ??= { current }),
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
  }, { Error, requestAnimationFrame: (run) => run() });
  const Component = load(file).default;
  const draw = () => { at = 0; effectAt = 0; return Component(props); };
  const one = (type) => find(draw(), (node) => node.type === type)[0]?.props;
  draw();
  return { draw, one, toasts, pushed };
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
  const page = mount(DIALOG, { api: { getSecondFactor: async () => status, renewRecoveryCodes: async () => ['cccc-dddd'] }, props: { onClose() {} } });
  await identify(page, 'สร้างชุดใหม่');
  const { closeOnEscape, closeOnBackdrop } = page.one('Modal');
  assert.deepEqual([closeOnEscape, closeOnBackdrop], [false, false]);
  const done = () => find(within(page), (node) => node.type === 'button' && text(node) === 'เสร็จ')[0].props.disabled;
  assert.equal(done(), true);
  find(within(page), (node) => node.type === 'RecoveryCodes')[0].props.onKept(true);
  assert.equal(done(), false);
});
