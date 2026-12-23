import { test } from 'node:test';
import assert from 'node:assert/strict';
import sourceLoader from './load-source.mjs';

// TASK-0459: the finish date staff tell a Custom customer. The real components are called as
// functions; layout and focus are not what these tests show.
const { finishDateNote, finishDayHint } = sourceLoader()('src/lib/custom-review.ts');
const jsx = (type, props) => ({ type, props });
const settle = () => new Promise((resolve) => setImmediate(resolve));
const elements = (node, out = []) => {
  if (Array.isArray(node)) node.forEach((child) => elements(child, out));
  else if (node && typeof node === 'object') {
    out.push(node);
    elements(node.props?.children, out);
    elements(node.props?.footer, out);
  }
  return out;
};
const text = (node) =>
  node === null || node === undefined || typeof node === 'boolean'
    ? ''
    : typeof node !== 'object'
      ? String(node)
      : Array.isArray(node)
        ? node.map(text).join('')
        : text(node.props?.children);

function component(file, pick, props) {
  const slots = [];
  let at = 0;
  const focused = [];
  const load = sourceLoader(
    {
      react: {
        useState: (initial) => {
          const slot = at++;
          if (!(slot in slots)) slots[slot] = initial;
          return [slots[slot], (next) => (slots[slot] = next)];
        },
      },
      'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'fragment' },
      '@/components/Button': 'btn',
      '@/components/DateField': 'date-field',
      '@/components/Modal': 'modal',
    },
    { document: { getElementById: (id) => ({ focus: () => focused.push(id) }) }, HTMLInputElement: class {} },
  );
  const Component = load(`src/app/admin/custom-review/components/${file}.tsx`)[pick];
  const draw = () => {
    at = 0;
    return Component(props);
  };
  const press = (label) =>
    elements(draw()).find((node) => node.type === 'btn' && text(node) === label).props.onClick();
  const field = () => elements(draw()).find((node) => typeof node.type === 'function' && node.props.help).props;
  return { draw, press, field, focused };
}
const DETAIL = {
  requestId: 'cr-1',
  code: 'CU202612220012',
  revision: 2,
  saleOrderCode: 'SO1',
  status: 'in_production',
  buyer: { name: 'ลูกค้า' },
  items: [{ saleUnit: 'ใบ', quantity: 50 }],
  finishDate: { promised: '2027-01-15', current: '2027-01-15' },
  finishDates: [{ date: '2027-01-15', setAt: '2026-12-22T03:00:00.000Z', setBy: 'นภา ศรีสุข' }],
};

test('the bar counts lateness from the first date, only until the goods are made', () => {
  const note = (promised, current, today, status = 'in_production') => {
    const value = finishDateNote({ status, finishDate: { promised, current } }, today);
    return value && { ...value };
  };
  assert.deepEqual(note('2027-01-15', '2027-01-15', '2026-12-22'), { text: 'อีก 24 วัน', late: false });
  assert.deepEqual(note('2027-01-15', '2027-01-15', '2027-01-15'), { text: 'วันนี้', late: false });
  assert.deepEqual(note('2027-01-15', '2027-01-22', '2027-01-15'), { text: 'แจ้งครั้งแรก 15 ม.ค. 2570', late: false });
  assert.deepEqual(note('2027-01-15', '2027-01-22', '2027-01-18'), { text: 'เลยวันแรกที่แจ้ง 3 วัน', late: true });
  assert.equal(note('2027-01-15', '2027-01-15', '2027-01-18', 'produced'), null);
  assert.equal(finishDateNote({ status: 'in_production', finishDate: null }, '2027-01-18'), null);
});

test('the day picked is named with its weekday and how far it is', () => {
  assert.equal(finishDayHint('2027-01-15', '2026-12-22'), 'วันศุกร์ อีก 24 วัน');
  assert.equal(finishDayHint('2026-12-22', '2026-12-22'), 'วันอังคาร วันนี้');
});

test('a design is not approved until a finish date is given, and the date goes with the approval', () => {
  const sent = [];
  const ui = component('ApproveDialog', 'default', {
    detail: DETAIL,
    originals: 3,
    open: true,
    pending: false,
    conflict: null,
    onApprove: (date) => sent.push(date),
  });
  assert.equal(ui.field().value, '', 'nothing is filled in for staff');
  ui.press('อนุมัติให้ผลิต');
  assert.deepEqual(sent, []);
  assert.equal(ui.field().error, 'เลือกกำหนดผลิตเสร็จ');
  assert.equal(ui.focused.length, 1);
  ui.field().onChange('2027-01-15');
  assert.equal(ui.field().error, '');
  ui.press('อนุมัติให้ผลิต');
  assert.deepEqual(sent, ['2027-01-15']);
});

test('moving the date shows who told each one, sends the new day, and says why it was refused', async () => {
  const sent = [];
  let answer = { ok: false, conflict: true, message: 'งานนี้ผลิตเสร็จแล้ว' };
  const ui = component('FinishDate', 'default', {
    detail: DETAIL,
    canMove: true,
    onMove: async (date) => {
      sent.push(date);
      return answer;
    },
    onReload: () => sent.push('reload'),
  });
  assert.match(text(ui.draw()), /แจ้งครั้งแรก22 ธ\.ค\. 2569 · นภา ศรีสุข15 ม\.ค\. 2570/);
  assert.equal(ui.field().help, 'สิทธิ์คืนเงินเต็มยังนับจาก 15 ม.ค. 2570');
  ui.field().onChange('2027-01-15');
  // The first "เลื่อนวัน" opens the dialog; the last one saves it.
  const save = () => elements(ui.draw()).filter((n) => n.type === 'btn' && text(n) === 'เลื่อนวัน').at(-1).props.onClick();
  save();
  assert.deepEqual(sent, [], 'the same day is no move');
  ui.field().onChange('2027-01-29');
  save();
  await settle();
  assert.deepEqual(sent, ['2027-01-29']);
  assert.match(text(ui.draw()), /เลื่อนวันไม่ได้ งานนี้ผลิตเสร็จแล้ว/);
  ui.press('โหลดข้อมูลล่าสุด');
  assert.deepEqual(sent, ['2027-01-29', 'reload']);
});

test('no way to move it once the goods are made or without the right; an old request can be given one', () => {
  const labels = (set, canMove = true) => {
    const tree = component('FinishDate', 'default', { detail: { ...DETAIL, ...set }, canMove }).draw();
    return tree && elements(tree.props.children[1]).filter((n) => n.type === 'btn').map(text);
  };
  assert.deepEqual(labels({}), ['เลื่อนวัน']);
  assert.deepEqual(labels({}, false), []);
  assert.deepEqual(labels({ status: 'produced' }), []);
  assert.deepEqual(labels({ finishDate: null, finishDates: [] }), ['ใส่กำหนด']);
  assert.equal(labels({ status: 'produced', finishDate: null, finishDates: [] }), null);
});

test('typing in the date field takes the page message away, so two never stand together', () => {
  const load = sourceLoader({
    react: { useState: (value) => [value, () => {}] },
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'fragment' },
    '@/components/Button': 'btn',
    '@/components/DateField': 'date-field',
    '@/components/Modal': 'modal',
  });
  const { FinishDateField } = load('src/app/admin/custom-review/components/FinishDate.tsx');
  const told = [];
  const field = (error) =>
    FinishDateField({ id: 'd', label: 'l', value: '', error, help: 'h', disabled: false, onChange: (v) => told.push(v) });
  field('').props.onInput();
  assert.deepEqual(told, []);
  field('เลือกกำหนดผลิตเสร็จ').props.onInput();
  assert.deepEqual(told, ['']);
});

test('the date can be moved while the goods are being made, not only right after approval', () => {
  const Workspace = (status, type = 'finish-date', props = {}) => {
    const load = sourceLoader({
      react: {
        useState: (value) => [typeof value === 'function' ? value() : value, () => {}],
        useRef: (value) => ({ current: value }),
        useEffect: () => {},
        useMemo: (make) => make(),
        useCallback: (fn) => fn,
      },
      'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'fragment' },
      'next/link': 'a',
      '@/components/Button': 'btn',
      '@/components/Toast': { useToast: () => ({ toast: () => {} }) },
      './FinishDate': 'finish-date',
      './ApproveDialog': 'approve',
      './GlbOpener': 'glb',
      './JobPanel': 'job',
    });
    return elements(
      load('src/app/admin/custom-review/components/ReviewWorkspace.tsx').default({
        detail: {
          ...DETAIL,
          status,
          approvedRevision: status === 'reviewing' ? null : 2,
          hasJobOrder: status !== 'reviewing',
          reviews: [],
          items: [],
          buyer: { name: 'ก', phone: '1' },
          recipient: { name: 'ก', phone: '1' },
        },
        can: { approve: true },
        busy: null,
        conflict: null,
        ...props,
      }),
    ).filter((node) => node.type === type);
  };
  const onMoveFinishDate = () => {};
  for (const status of ['approved_for_production', 'in_production']) {
    const shown = Workspace(status, 'finish-date', { onMoveFinishDate });
    assert.equal(shown.length, 1, status);
    assert.equal(shown[0].props.onMove, onMoveFinishDate, status);
  }

  // The date chosen in the dialog is what the approval is asked with.
  const asked = [];
  const [dialog] = Workspace('reviewing', 'approve', { onAct: async (...args) => asked.push(args) });
  dialog.props.onApprove('2027-01-15');
  assert.deepEqual(asked, [['approved', '2027-01-15']]);
});

test('the page sends the date on to the API, for an approval and for a move', async () => {
  const record = { ...DETAIL, requestId: '00000000-0000-4000-8000-000000000001' };
  const calls = [];
  const answer = (name) => async (...args) => {
    calls.push([name, ...args]);
    return record;
  };
  let slot = 0;
  const load = sourceLoader({
    react: {
      // The second state is the loaded record.
      useState: (value) => [slot++ === 1 ? { key: '', detail: record, error: null } : value, () => {}],
      useRef: (value) => ({ current: value }),
      useEffect: () => {},
      useCallback: (fn) => fn,
      Suspense: 'suspense',
    },
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'fragment' },
    'js-cookie': { get: () => undefined },
    axios: { isAxiosError: () => false, isCancel: () => false },
    'next/navigation': {
      useRouter: () => ({ replace: () => {} }),
      usePathname: () => '/admin/custom-review',
      useSearchParams: () => new URLSearchParams({ id: record.requestId }),
    },
    '@/components/Button': 'btn',
    '@/components/Toast': { useToast: () => () => {} },
    '@/hooks/usePermissions': { usePermissions: () => ({ can: () => true }) },
    '@/hooks/useMediaQuery': { useMediaQuery: () => true },
    '@/contexts/SidebarContext': { useCompactSidebar: () => {} },
    '@/lib/api-error': { getApiErrorMessage: String },
    '@/models/custom-review': {
      customReviewModel: { approve: answer('approve'), moveFinishDate: answer('move') },
    },
    './components/QueueRail': 'rail',
    './components/ReviewWorkspace': 'workspace',
    './use-review-queue': { useReviewQueue: () => ({ data: null, reload: () => {} }) },
    './custom-review.css': {},
  });
  const Page = load('src/app/admin/custom-review/page.tsx').default;
  const inner = Page().props.children;
  const workspace = elements(inner.type(inner.props)).find((node) => node.type === 'workspace');
  assert.equal(await workspace.props.onAct('approved', '2027-01-15'), true);
  const moved = await workspace.props.onMoveFinishDate('2027-01-22');
  assert.equal(moved.ok, true);
  assert.deepEqual(calls, [
    ['approve', record.requestId, 2, '2027-01-15'],
    ['move', record.requestId, '2027-01-22'],
  ]);
});

test('a search result in production says so and is counted', () => {
  const load = sourceLoader({
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'fragment' },
    'next/link': 'a',
    '@/components/Button': 'btn',
  });
  const Rail = load('src/app/admin/custom-review/components/QueueRail.tsx').default;
  const row = {
    id: DETAIL.requestId, code: DETAIL.code, saleOrderCode: 'SO1', status: 'in_production', revision: 2,
    buyerName: 'ก', updatedAt: '2026-12-22T03:00:00.000Z', lastReview: null,
  };
  const zero = { awaiting_line_files: 0, reviewing: 0, needs_changes: 0, approved_for_production: 0 };
  const tree = Rail({
    queue: { filter: 'all', query: 'CU', term: 'CU', data: { data: [row], meta: { total: 1, counts: { ...zero, in_production: 1 } } } },
    selectedId: null,
    hrefFor: (id) => `?id=${id}`,
  });
  const found = elements(tree).find((node) => node.type === 'a');
  assert.match(text(found), /CU202612220012กำลังผลิต/);
  assert.match(text(tree), /ทั้งหมด 1/);
});

test('a typed past day is refused in the words of the field that asked for it', () => {
  const said = (minMessage) => {
    let at = 0;
    const slots = [];
    const load = sourceLoader({
      react: {
        useId: () => 'd',
        useRef: (value) => ({ current: value }),
        useEffect: () => {},
        useState: (value) => {
          const slot = at++;
          if (!(slot in slots)) slots[slot] = typeof value === 'function' ? value() : value;
          return [slots[slot], (next) => (slots[slot] = next)];
        },
      },
      'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'fragment' },
      '@/hooks/useMediaQuery': { useMediaQuery: () => false },
      './Popover': 'popover',
      './BottomSheet': 'sheet',
      '@/components/Popover': 'popover',
      '@/components/BottomSheet': 'sheet',
    });
    const Field = load('src/components/DateField.tsx').default;
    const draw = () => {
      at = 0;
      return Field({ value: '', onChange: () => {}, label: 'l', min: '2026-12-22', minMessage });
    };
    const input = () => elements(draw()).find((node) => node.type === 'input').props;
    input().onChange({ target: { value: '1/12/2569' } });
    input().onBlur({});
    return text(draw());
  };
  assert.match(said('เลือกวันย้อนหลังไม่ได้'), /เลือกวันย้อนหลังไม่ได้/);
  assert.doesNotMatch(said(undefined), /เลือกวันย้อนหลังไม่ได้/);
});
