// TASK-0471: fails when a production dependency has a known high or critical
// vulnerability that `audit-exceptions.json` does not accept until a date.
//
// Two sources, because one is not enough: `npm audit`, and the framework's own
// GitHub advisories. On 2026-12-23 `npm audit` still said nothing about the
// eight Next.js advisories published eight days earlier.
//
// Same file in the API, Admin and Store repositories; change all three. Each
// runs the same tests in its `dependencies` check.
import { spawnSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const BLOCKING = new Set(['high', 'critical']);
const WATCHED = { next: 'vercel/next.js' };

const MAX_EXCEPTION_DAYS = 180;

const parse = (version) => {
  const [core, ...rest] = version.replace(/^v/, '').split('+')[0].split('-');
  const [major = 0, minor = 0, patch = 0] = core.split('.').map(Number);
  return { core: [major, minor, patch], pre: rest.join('-') };
};

/** Semver order: `16.5.2-canary.1` comes before `16.5.2`. */
export function compareVersions(a, b) {
  const [x, y] = [parse(a), parse(b)];
  for (let i = 0; i < 3; i += 1)
    if (x.core[i] !== y.core[i]) return Math.sign(x.core[i] - y.core[i]);
  if (x.pre === y.pre) return 0;
  if (!x.pre || !y.pre) return x.pre ? -1 : 1;
  return Math.sign(x.pre.localeCompare(y.pre, 'en', { numeric: true }));
}

const satisfies = (version, { operator, bound }) => {
  const order = compareVersions(version, bound);
  switch (operator) {
    case '>=':
      return order >= 0;
    case '<=':
      return order <= 0;
    case '>':
      return order > 0;
    case '<':
      return order < 0;
    default:
      return order === 0;
  }
};

const VERSION = String.raw`v?\d+(?:\.(?:\d+|[xX*?]))*(?:-[A-Za-z][\w.]*)?`;
const CLAUSE = new RegExp(
  String.raw`(>=|<=|>|<|=)?\s*(${VERSION})(?:\s+-\s+(${VERSION}))?`,
  'g',
);
const WILDCARD = /\.[xX*?].*$/;

/** `16.5` names every 16.5.x, as it does for npm. */
const widen = (version) =>
  /^v?\d+(?:\.\d+)?$/.test(version) ? `${version}.x` : version;

const normalize = (text) =>
  text
    .replaceAll('≥', '>=')
    .replaceAll('≤', '<=')
    .replaceAll('=>', '>=')
    .replaceAll('=<', '<=');

/** `16.3.?` -> `16.4`: the first version past everything the text could mean. */
const pastWildcard = (version) => {
  const known = version.replace(/^v/, '').replace(WILDCARD, '').split('.');
  known[known.length - 1] = String(Number(known.at(-1)) + 1);
  return known.join('.');
};

/** A wildcard takes the widest meaning it can have. */
function bounds(operator = '=', text) {
  const version = /^[<>]$|^>=$/.test(operator) ? text : widen(text);
  if (!WILDCARD.test(version)) return [{ operator, bound: version }];
  const from = { operator: '>=', bound: version.replace(WILDCARD, '') };
  const to = { operator: '<', bound: pastWildcard(version) };
  if (operator.startsWith('>')) return [from];
  return operator.startsWith('<') ? [to] : [from, to];
}

/**
 * Maintainers type these ranges by hand: `>= 16.0.0, <= 16.5.1`,
 * `=>14.0 <14.2.25`, `>=13.0.0 <15.0.8, >=16.0.0 <16.1.5`, `>= 14, >=15`,
 * `< 16.3.?`, `15.0.0 - 15.4.4`, `16.x`. An upper bound closes one range.
 * Where none is given, the patched versions decide. Anything left over that
 * this does not understand counts as affected; an exception can accept it.
 */
export function isAffected(version, range, patched = '') {
  const text = normalize(range);
  const leftover = text
    .replace(CLAUSE, ' ')
    .replace(/\band\b|\bor\b|\|\||[,\s]/g, '');
  if (leftover) return true;
  const clauses = [...text.matchAll(CLAUSE)].flatMap(
    ([, operator, from, to]) =>
      to
        ? [...bounds('>=', from), ...bounds('<=', to)]
        : bounds(operator, from),
  );
  if (!clauses.length) return true;
  const ranges = [];
  let open = [];
  for (const clause of clauses) {
    // A second lower bound before any upper bound starts another open range.
    if (open.length && !clause.operator.startsWith('<')) {
      ranges.push({ clauses: open, closed: false });
      open = [];
    }
    open.push(clause);
    if (!clause.operator.startsWith('>')) {
      ranges.push({ clauses: open, closed: true });
      open = [];
    }
  }
  if (open.length) ranges.push({ clauses: open, closed: false });
  return ranges.some(
    (item) =>
      item.clauses.every((clause) => satisfies(version, clause)) &&
      (item.closed || !isPatched(version, patched)),
  );
}

/** At or past the fix of its own minor line, or past every listed fix. */
function isPatched(version, patched) {
  const fixes = (normalize(patched).match(new RegExp(VERSION, 'g')) ?? [])
    .map(widen)
    .map((fix) => (WILDCARD.test(fix) ? pastWildcard(fix) : fix))
    .sort(compareVersions);
  if (!fixes.length) return false;
  const line = (value) => parse(value).core.slice(0, 2).join('.');
  return (
    compareVersions(version, fixes.at(-1)) >= 0 ||
    fixes.some(
      (fix) =>
        line(fix) === line(version) && compareVersions(version, fix) >= 0,
    )
  );
}

/** Advisories in an `npm audit --json` report, one per package and id. */
export function fromNpmAudit(report) {
  if (!report?.vulnerabilities)
    throw new Error(
      `npm audit gave no report: ${JSON.stringify(report?.error ?? report)}`,
    );
  const found = new Map();
  for (const { via } of Object.values(report.vulnerabilities))
    for (const advisory of via) {
      if (typeof advisory === 'string' || !BLOCKING.has(advisory.severity))
        continue;
      const id = advisory.url.split('/').pop();
      found.set(`${advisory.name} ${id}`, {
        id,
        package: advisory.name,
        severity: advisory.severity,
        title: advisory.title,
      });
    }
  return [...found.values()];
}

/** Every installed copy, nested ones included. */
export function installedVersions(packages, name) {
  return [
    ...new Set(
      Object.entries(packages)
        .filter(([path]) => path.endsWith(`node_modules/${name}`))
        .map(([, item]) => item.version),
    ),
  ];
}

/** Published repository advisories that cover the installed version. */
export function fromRepository(name, version, advisories) {
  return advisories
    .filter(
      (advisory) =>
        BLOCKING.has(advisory.severity) &&
        (advisory.vulnerabilities ?? []).some(
          (item) =>
            [name, `${name}.js`].includes(item.package?.name?.trim()) &&
            isAffected(
              version,
              item.vulnerable_version_range ?? '',
              item.patched_versions ?? '',
            ),
        ),
    )
    .map((advisory) => ({
      id: advisory.ghsa_id,
      package: name,
      severity: advisory.severity,
      title: advisory.summary,
    }));
}

const DAY = 24 * 60 * 60 * 1000;

/** A real calendar day, at most 180 days ahead: an exception is not a pardon. */
const isAllowedExpiry = (expires, today) => {
  const time = Date.parse(`${expires}T00:00:00Z`);
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(expires ?? '') &&
    !Number.isNaN(time) &&
    new Date(time).toISOString().startsWith(expires) &&
    time - Date.parse(`${today}T00:00:00Z`) <= MAX_EXCEPTION_DAYS * DAY
  );
};

/** Splits findings by exception. One lasts through its `expires` day, in UTC. */
export function applyExceptions(findings, exceptions, today) {
  for (const item of exceptions)
    if (
      !item.id ||
      !item.package ||
      !item.reason?.trim() ||
      !isAllowedExpiry(item.expires, today)
    )
      throw new Error(
        `audit exception needs id, package, reason and expires (YYYY-MM-DD, at most ${MAX_EXCEPTION_DAYS} days ahead): ${JSON.stringify(item)}`,
      );
  const matches = (item, finding) =>
    item.id === finding.id && item.package === finding.package;
  const accepted = (finding) =>
    exceptions.some((item) => matches(item, finding) && item.expires >= today);
  return {
    blocking: findings.filter((finding) => !accepted(finding)),
    accepted: findings.filter(accepted),
    unused: exceptions.filter(
      (item) => !findings.some((finding) => matches(item, finding)),
    ),
  };
}

async function repositoryAdvisories(repository) {
  const headers = { accept: 'application/vnd.github+json' };
  if (process.env.GITHUB_TOKEN)
    headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const response = await fetch(
    `https://api.github.com/repos/${repository}/security-advisories?state=published&sort=published&per_page=100`,
    { headers, signal: AbortSignal.timeout(20_000) },
  );
  if (!response.ok)
    throw new Error(`${repository} advisories: HTTP ${response.status}`);
  return response.json();
}

async function main() {
  const audit = spawnSync(
    'npm audit --omit=dev --package-lock-only --json',
    { shell: true, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  const findings = fromNpmAudit(JSON.parse(audit.stdout || '{}'));
  const { packages } = JSON.parse(readFileSync('package-lock.json', 'utf8'));
  for (const [name, repository] of Object.entries(WATCHED)) {
    const versions = installedVersions(packages, name);
    console.log(`${name}: ${versions.join(', ') || 'not installed'}`);
    if (!versions.length) continue;
    const advisories = await repositoryAdvisories(repository);
    for (const version of versions)
      for (const finding of fromRepository(name, version, advisories))
        if (!findings.some((known) => known.id === finding.id))
          findings.push(finding);
  }
  const exceptions = JSON.parse(readFileSync('audit-exceptions.json', 'utf8'));
  const today = new Date().toISOString().slice(0, 10);
  const result = applyExceptions(findings, exceptions, today);
  const line = (item) =>
    `${item.severity} ${item.package} ${item.id} ${item.title}`;
  for (const item of result.accepted) console.log(`accepted: ${line(item)}`);
  for (const item of result.unused)
    console.log(`exception no longer needed: ${item.package} ${item.id}`);
  for (const item of result.blocking) console.error(`BLOCKED: ${line(item)}`);
  console.log(
    `${findings.length} high/critical, ${result.blocking.length} blocking`,
  );
  if (result.blocking.length) process.exitCode = 1;
}

// Real paths: started through a link, it must still run rather than pass.
if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
)
  await main();
