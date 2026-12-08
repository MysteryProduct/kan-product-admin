import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';

// TASK-0392 D5: a Popover opened from inside another one (a DateField calendar in a filter panel) is
// portalled to the body. A click in it must not close the outer panel, and Esc closes only the top one.
// Set POPOVER_TEST_SOURCE_ROOT to an isolated earlier `src` copy for the before-change comparison.

class Node {
  constructor(parent = null) { this.parent = parent; this.isConnected = true; }
  contains(node) {
    for (let at = node; at; at = at.parent) if (at === this) return true;
    return false;
  }
  focus() { document.activeElement = this; }
  querySelector() { return null; }
}
const document = { activeElement: null, listeners: [] };
document.addEventListener = (type, callback) => document.listeners.push({ type, callback });
document.removeEventListener = (type, callback) => {
  document.listeners = document.listeners.filter((entry) => entry.type !== type || entry.callback !== callback);
};

function loadPopover() {
  const effects = [];
  const jsx = (type, props) => {
    if (props?.className === 'ka-popover') props.ref.current = new Node();
    return { type, props };
  };
  const context = vm.createContext({
    document, exports: {}, window: {},
    require: (name) => {
      if (name === 'react') return {
        useRef: (current) => ({ current }),
        useEffect: (callback) => effects.push(callback),
        useLayoutEffect: () => {},
      };
      if (name === 'react-dom') return { createPortal: (child) => child };
      if (name === '@/hooks/useMediaQuery') return { useIsPhone: () => false };
      if (name === '@/lib/popover-position') return { placePopover: () => ({ left: 0, top: 0, maxHeight: null }) };
      if (name === '@/components/BottomSheet') return { default: 'sheet' };
      return { jsx, jsxs: jsx };
    },
  });
  const file = process.env.POPOVER_TEST_SOURCE_ROOT
    ? path.join(process.env.POPOVER_TEST_SOURCE_ROOT, 'components/Popover.tsx')
    : new URL('../src/components/Popover.tsx', import.meta.url);
  vm.runInContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 },
  }).outputText, context);
  return (anchor, onClose) => {
    effects.length = 0;
    const tree = context.exports.default({ open: true, onClose, anchorRef: { current: anchor }, title: 'ทดสอบ', children: null });
    const cleanups = effects.map((callback) => callback());
    return { panel: tree.props.ref.current, close: () => cleanups.forEach((cleanup) => cleanup?.()) };
  };
}

function dispatch(type, event) {
  let stopped = false;
  const full = { preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() { stopped = true; }, ...event };
  for (const { type: listened, callback } of [...document.listeners]) {
    if (stopped) break;
    if (listened === type) callback(full);
  }
}

function nested() {
  const open = loadPopover();
  const closed = [];
  const outerAnchor = new Node();
  const outer = open(outerAnchor, () => closed.push('outer'));
  const innerAnchor = new Node(outer.panel); // the calendar button inside the filter panel
  const inner = open(innerAnchor, () => closed.push('inner'));
  return { outer, inner, closed, done: () => { inner.close(); outer.close(); } };
}

test('a click in a popover opened from inside another one does not close the outer one', () => {
  const s = nested();
  const day = new Node(s.inner.panel);
  dispatch('mousedown', { target: day });
  assert.deepEqual(s.closed, []);
  s.done();
});

test('a click in the outer popover closes only the one opened from it', () => {
  const s = nested();
  dispatch('mousedown', { target: new Node(s.outer.panel) });
  assert.deepEqual(s.closed, ['inner']);
  s.done();
});

test('a click outside both closes both, and Esc closes only the top one', () => {
  let s = nested();
  dispatch('mousedown', { target: new Node() });
  assert.deepEqual([...s.closed].sort(), ['inner', 'outer']);
  s.done();
  s = nested();
  dispatch('keydown', { key: 'Escape' });
  assert.deepEqual(s.closed, ['inner']);
  s.done();
  assert.equal(document.listeners.length, 0);
});

test('one popover alone still closes on Esc and on a click outside', () => {
  const open = loadPopover();
  const closed = [];
  const single = open(new Node(), () => closed.push('one'));
  dispatch('keydown', { key: 'Escape' });
  dispatch('mousedown', { target: new Node() });
  assert.deepEqual(closed, ['one', 'one']);
  single.close();
});
