// TASK-0471: fails when a production dependency has a known high or critical
// vulnerability that `audit-exceptions.json` does not accept until a date.
//
// Two sources, because one is not enough: `npm audit`, and the framework's own
// GitHub advisories. On 2026-12-23 `npm audit` still said nothing about the
// eight Next.js advisories published eight days earlier.
//
// Same file in the API, Admin and Store repositories; change all three.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const BLOCKING = new Set(['high', 'critical']);
const WATCHED = { next: 'vercel/next.js' };

const parts = (version) =>
  version.replace(/^v/, '').split(/[-+]/)[0].split('.').map(Number);

export function compareVersions(a, b) {
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i += 1) {
    const difference = (x[i] ?? 0) - (y[i] ?? 0);
    if (difference) return Math.sign(difference);
  }
  return 0;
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

/**
 * Maintainers type these ranges by hand: `>= 16.0.0, <= 16.5.1`,
 * `=>14.0 <14.2.25`, `>=13.0.0 <15.0.8, >=16.0.0 <16.1.5`, `>= 14, >=15`.
 * An upper bound closes one range. Where none is given, the patched versions
 * decide. Text without any version counts as affected.
 */
export function isAffected(version, range, patched = '') {
  const clauses = [
    ...range.matchAll(/(>=|=>|<=|=<|>|<|=)?\s*v?(\d+(?:\.\d+)*(?:-[\w.]+)?)/g),
  ].map(([, operator = '=', bound]) => ({
    operator: operator.replace('=>', '>=').replace('=<', '<='),
    bound,
  }));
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
    ({ clauses: bounds, closed }) =>
      bounds.every((clause) => satisfies(version, clause)) &&
      (closed || !isPatched(version, patched)),
  );
}

/** At or past the fix of its own minor line, or past every listed fix. */
function isPatched(version, patched) {
  const fixes = (patched.match(/\d+(?:\.\d+)+/g) ?? []).sort(compareVersions);
  if (!fixes.length) return false;
  const line = (value) => parts(value).slice(0, 2).join('.');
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

/** Published repository advisories that cover the installed version. */
export function fromRepository(name, version, advisories) {
  return advisories
    .filter(
      (advisory) =>
        BLOCKING.has(advisory.severity) &&
        (advisory.vulnerabilities ?? []).some(
          (item) =>
            item.package?.name?.trim() === name &&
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

/** Splits findings by exception. An exception lasts through its `expires` day. */
export function applyExceptions(findings, exceptions, today) {
  for (const item of exceptions)
    if (
      !item.id ||
      !item.package ||
      !item.reason?.trim() ||
      !/^\d{4}-\d{2}-\d{2}$/.test(item.expires ?? '')
    )
      throw new Error(
        `audit exception needs id, package, reason and expires (YYYY-MM-DD): ${JSON.stringify(item)}`,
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
    const version = packages[`node_modules/${name}`]?.version;
    if (!version) continue;
    for (const finding of fromRepository(
      name,
      version,
      await repositoryAdvisories(repository),
    ))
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

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  await main();
