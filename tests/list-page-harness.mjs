import sourceLoader from './load-source.mjs';

// TASK-0484: an Admin list page is called as a function with its state kept in a list and its children
// replaced by names, so a test can read what the page asks the API for and what each row offers.
// Widths and real focus are checked in a browser.
const jsx = (type, props, key) => ({ type, key, props: props ?? {} });
const wrap = (value) => ({ __esModule: true, default: value });
export const settle = () => new Promise((done) => setTimeout(done, 5));

export function find(node, match, out = []) {
  if (Array.isArray(node)) node.forEach((child) => find(child, match, out));
  else if (node && typeof node === 'object' && 'props' in node) {
    if (match(node)) out.push(node);
    find(node.props.children, match, out);
  }
  return out;
}

export const text = (node) => {
  if (Array.isArray(node)) return node.map(text).join('');
  if (node && typeof node === 'object') return text(node.props?.children);
  return typeof node === 'boolean' || node == null ? '' : String(node);
};

export const listOf = (rows) => ({ data: rows, meta: { total: rows.length, page: 1, last_page: 1 } });

/** `models` maps a model module to its methods; `children` lists the page's own component modules. */
export async function openPage(file, { rights, user = { employee_id: 'me', license_id: 'mine' }, models, children }) {
  const state = [], seen = [], focused = [], loggedOut = [], pushed = [];
  let at = 0, effectAt = 0, pending = [];
  // Focus stands on an element of the page until a test says its element is gone (`page.loseFocus()`).
  const body = {};
  const doc = { body, activeElement: {}, addEventListener() {}, removeEventListener() {} };
  const react = {
    useState: (initial) => {
      const i = at++;
      if (!(i in state)) state[i] = typeof initial === 'function' ? initial() : initial;
      return [state[i], (next) => { state[i] = typeof next === 'function' ? next(state[i]) : next; }];
    },
    // The callback of the first draw with the same inputs, as React keeps it.
    useCallback: (run, deps) => {
      const i = at++;
      if (!state[i] || deps.some((dep, n) => dep !== state[i].deps[n])) state[i] = { run, deps };
      return state[i].run;
    },
    // A ref without a value is an element on the page; the others keep theirs.
    useRef: (current) => (state[at++] ??= { current: current ?? { focus: () => focused.push('list'), scrollIntoView() {} } }),
    useEffect: (run, deps) => {
      const i = effectAt++;
      if (!seen[i] || deps.some((dep, n) => dep !== seen[i][n])) pending.push(run);
      seen[i] = deps;
    },
  };
  react.default = react;
  const load = sourceLoader({
    react,
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'fragment' },
    'next/navigation': { useRouter: () => ({ push: (href) => pushed.push(href) }) },
    '@/components/DataTable': { DataTable: 'DataTable' },
    '@/components/LoadErrorBanner': { ...wrap('Banner'), loadErrorText: (what, error) => `โหลด${what}ไม่สำเร็จ: ${error.message}` },
    '@/hooks/usePermissions': { usePermissions: () => ({ can: (menu, right) => rights.includes(`${menu}:${right}`) }) },
    '@/contexts/AuthContext': { useAuth: () => ({ user, forgetSession: () => loggedOut.push(1), refreshSession: async () => {} }) },
    ...Object.fromEntries(Object.entries(models).map(([name, methods]) => [name, wrap(class { constructor() { Object.assign(this, methods); } })])),
    ...Object.fromEntries(['LoadingSkeleton', 'ConfirmDialog', 'ActionResultDialog', 'StatusBadge'].map((name) => [`@/components/${name}`, wrap(name)])),
    ...Object.fromEntries(children.map((name) => [name, wrap(name.split('/').at(-1))])),
  }, {
    console: { ...console, error() {} }, Error,
    requestAnimationFrame: (run) => run(), document: doc,
  });
  const Page = load(file).default;
  const draw = () => {
    let tree;
    // A set during the draw is drawn again, as React does.
    for (let turn = 0; turn < 3; turn++) { at = 0; effectAt = 0; tree = Page(); }
    return tree;
  };
  const flush = async () => {
    draw();
    const runs = pending;
    pending = [];
    runs.forEach((run) => run());
    await settle();
    return draw();
  };
  const all = (type) => find(draw(), (node) => node.type === type);
  await flush();
  const table = () => all('DataTable')[0].props;
  return {
    loseFocus: () => { doc.activeElement = body; },
    focused, loggedOut, pushed, flush, draw, all, table,
    one: (type) => all(type)[0].props,
    cells: (row) => table().columns.map((column) => text(column.render(row[column.key], row))),
    nameCell: (row) => table().columns[0].render(row[table().columns[0].key], row),
    menu: (row) => table().rowActions?.items(row) ?? null,
    press: (row, label) => table().rowActions.items(row).find((item) => item.label === label).onSelect(),
    button: (label) => find(draw(), (node) => node.type === 'button' && text(node) === label)[0]?.props,
    type: (value) => find(draw(), (node) => node.type === 'input')[0].props.onChange({ target: { value } }),
    confirm: () => find(draw(), (node) => node.type === 'ConfirmDialog' && node.props.isOpen)[0]?.props,
    result: () => all('ActionResultDialog')[0].props,
    hidden: () => find(draw(), (node) => node.type === 'div' && 'hidden' in node.props)[0].props.hidden,
    // The failed-load line, drawn by the shared banner or by the page itself.
    failure: () => {
      const tree = draw();
      const shared = find(tree, (node) => node.type === 'Banner')[0]?.props;
      if (shared) return shared.message ? { message: shared.message, retry: shared.onRetry } : null;
      const own = find(tree, (node) => node.props.role === 'alert')[0];
      return own ? { message: text(own), retry: find(own, (node) => node.type === 'button')[0].props.onClick } : null;
    },
  };
}
