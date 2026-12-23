import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyExceptions,
  fromNpmAudit,
  fromRepository,
  installedVersions,
  isAffected,
} from '../scripts/audit-gate.mjs';

const finding = { id: 'GHSA-a', package: 'left', severity: 'high', title: 't' };
const exception = {
  id: 'GHSA-a',
  package: 'left',
  reason: 'not reachable',
  expires: '2027-01-31',
};

test('advisory ranges, as maintainers write them', () => {
  const cases = [
    ['16.4.6', '>= 16.0.0, <= 16.5.1', '16.5.2', true],
    ['16.5.2', '>= 16.0.0, <= 16.5.1', '16.5.2', false],
    ['16.10.0', '< 16.9.0', '', false],
    ['16.5.2', '=>14.0 <14.2.25', '', false],
    ['14.1.0', '=>14.0 <14.2.25', '', true],
    ['15.1.0', '>15.0.4 and <15.2.0', '', true],
    ['16.1.4', '>=13.0.0 <15.0.8, >=16.0.0 <16.1.5', '', true],
    ['15.9.0', '>=13.0.0 <15.0.8, >=16.0.0 <16.1.5', '', false],
    ['16.5.2', '>= 13.3, >= 14, >=15, >=16', '15.1.11, 16.0.10', false],
    ['15.1.5', '>= 13.3, >= 14, >=15, >=16', '15.0.7, 15.1.11, 16.0.10', true],
    ['15.1.5', '>=13.5.1', '', true],
    ['1.2.3', 'all versions', '', true],
    // Typed this way in the Next.js feed (TASK-0471 review F1).
    ['16.3.2', '>= 16.0.0 < 16.3.?', '16.3.?', true],
    ['16.5.2', '>= 16.0.0 < 16.3.?', '16.3.?', false],
    ['16.3.2', '>= 16.0.0', '16.3.?', true],
    ['15.2.0', '< 14.2.31, 15.0.0 - 15.4.4', '', true],
    ['15.4.5', '< 14.2.31, 15.0.0 - 15.4.4', '', false],
    ['16.4.0', '16.x', '', true],
    ['17.0.0', '16.x', '', false],
    ['16.4.0', '≥16.0.0 ≤16.5.1', '', true],
    ['16.4.0', '>= 16.0.0 until 16.2.0', '', true],
    // A short version names its whole line (review F11).
    ['16.5.1', '>= 16.0.0 <= 16.5', '', true],
    ['16.6.0', '>= 16.0.0 <= 16.5', '', false],
    ['16.5.0', '>= 16.0.0 < 16.5', '', false],
    ['15.4.4', '15.0.0 - 15.4', '', true],
    ['16.4.0', '16', '', true],
    ['16.4.0', '<= 16', '', true],
    ['16.4.2', '16.4', '', true],
    ['16.4.0', '>= 16.0.0', '16', true],
    ['16.5.2-canary.1', '>= 16.0.0, < 16.5.2', '16.5.2', true],
  ];
  for (const [version, range, patched, expected] of cases)
    assert.equal(
      isAffected(version, range, patched),
      expected,
      `${version} in ${range}`,
    );
});

test('npm audit: only high and critical, once each', () => {
  const via = (severity, id) => ({
    name: 'left',
    severity,
    title: 't',
    url: `https://github.com/advisories/${id}`,
  });
  const report = {
    vulnerabilities: {
      left: { via: [via('high', 'GHSA-a'), via('moderate', 'GHSA-b')] },
      right: { via: ['left', via('high', 'GHSA-a')] },
    },
  };
  assert.deepEqual(fromNpmAudit(report), [finding]);
  assert.throws(() => fromNpmAudit({ error: { code: 'ENOTFOUND' } }));
});

test('repository advisories: the installed version and package decide', () => {
  const advisory = {
    ghsa_id: 'GHSA-a',
    severity: 'high',
    summary: 't',
    vulnerabilities: [
      { package: { name: 'left' }, vulnerable_version_range: '< 2.0.0' },
    ],
  };
  assert.deepEqual(fromRepository('left', '1.9.0', [advisory]), [finding]);
  assert.deepEqual(fromRepository('left', '2.0.0', [advisory]), []);
  assert.deepEqual(fromRepository('other', '1.9.0', [advisory]), []);
  const named = { package: { name: 'left.js' }, vulnerable_version_range: '*' };
  assert.equal(
    fromRepository('left', '9.0.0', [{ ...advisory, vulnerabilities: [named] }])
      .length,
    1,
  );
});

test('nested copies are checked too', () => {
  const packages = {
    'node_modules/next': { version: '16.5.2' },
    'node_modules/a/node_modules/next': { version: '16.5.1' },
    'node_modules/not-next': { version: '1.0.0' },
  };
  assert.deepEqual(installedVersions(packages, 'next'), ['16.5.2', '16.5.1']);
});

test('an exception holds through its last day, then blocks again', () => {
  const on = (today) => applyExceptions([finding], [exception], today);
  assert.equal(on('2027-01-31').blocking.length, 0);
  assert.equal(on('2027-02-01').blocking.length, 1);
  assert.equal(applyExceptions([], [exception], '2027-01-01').unused.length, 1);
});

test('an exception without a reason or a real, near date is refused', () => {
  for (const broken of [
    { ...exception, reason: ' ' },
    { ...exception, expires: undefined },
    { ...exception, expires: '2027-99-99' },
    { ...exception, expires: '2027-02-30' },
    { ...exception, expires: '9999-12-31' },
  ])
    assert.throws(() => applyExceptions([finding], [broken], '2027-01-01'));
});
