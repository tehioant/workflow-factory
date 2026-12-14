import assert from 'node:assert/strict';
import test from 'node:test';
import { compare } from '../scripts/flaky-tests.mjs';

const failed = {
  run: '10',
  attempt: '1',
  job: '20',
  logSha256: 'a'.repeat(64),
  checkout: 'b'.repeat(40),
  workspace: 'root',
  platform: 'ubuntu-24.04-x64/image-1',
  toolchain: 'node 24.22.3 npm 11.19.1',
  options: 'verify/default',
  conclusion: 'failure',
  cases: [{ id: 'test/sample.test.mjs :: example', outcome: 'fail' }],
};
const passed = {
  ...failed,
  attempt: '2',
  job: '21',
  logSha256: 'c'.repeat(64),
  conclusion: 'success',
  cases: [{ id: failed.cases[0].id, outcome: 'pass' }],
};

test('mixed saved case outcomes retain both job links as a suspicion only', () => {
  const report = compare([failed, passed]);
  assert.equal(report.groups.length, 1);
  const [group] = report.groups;
  assert.equal(group.status, 'suspected');
  assert.equal(group.id, failed.cases[0].id);
  assert.deepEqual(group.observations, [
    {
      attempt: '10/1',
      outcome: 'fail',
      evidence: 'https://github.com/tehioant/workflow-factory/actions/runs/10/job/20',
    },
    {
      attempt: '10/2',
      outcome: 'pass',
      evidence: 'https://github.com/tehioant/workflow-factory/actions/runs/10/job/21',
    },
  ]);
});
test('changed comparison inputs and cancelled jobs cannot establish case history', () => {
  for (const change of [
    { checkout: 'f'.repeat(40) },
    { workspace: 'frontend' },
    { platform: 'ubuntu-24.04-x64/image-2' },
    { toolchain: 'node 24.22.4 npm 11.19.1' },
    { options: 'verify/serial' },
    { cases: [{ id: 'test/other.test.mjs :: example', outcome: 'pass' }] },
  ]) {
    const report = compare([failed, { ...passed, ...change }]);
    assert.equal(report.history, 'insufficient');
    assert.deepEqual(
      report.groups.map((g) => g.status),
      ['insufficient', 'insufficient'],
    );
  }
  assert.equal(compare([]).history, 'insufficient');
  const partial = compare([failed, { ...passed, conclusion: 'cancelled' }]);
  assert.equal(partial.excluded, 1);
  assert.equal(partial.groups[0].observations.length, 1);
  assert.equal(partial.history, 'insufficient');
  const repeat = compare([failed, { ...passed, conclusion: 'failure', cases: failed.cases }]);
  assert.equal(repeat.history, 'comparable');
  assert.equal(repeat.groups[0].status, 'consistent');
});

test('replayed logs, jobs, attempts and duplicate cases fail closed', () => {
  for (const copy of [
    failed,
    { ...passed, attempt: failed.attempt },
    { ...passed, job: failed.job },
    { ...passed, logSha256: failed.logSha256 },
  ]) {
    assert.throws(() => compare([failed, copy]), /Duplicate/);
  }
  assert.throws(
    () => compare([{ ...failed, cases: [...failed.cases, ...passed.cases] }]),
    /Duplicate/,
  );
});

test('incomplete or malformed saved evidence is not comparable even when repeated', () => {
  for (const change of [
    { run: '010' },
    { job: 1 },
    { attempt: '0' },
    { checkout: 'HEAD' },
    { workspace: '' },
    { toolchain: 'node' },
    { platform: 'unknown' },
    { options: undefined },
    { logSha256: 'short' },
    { cases: [{ id: 'example', outcome: 'pass' }] },
    { cases: [{ id: failed.cases[0].id, outcome: 'skip' }] },
  ])
    assert.throws(
      () =>
        compare([
          { ...failed, ...change },
          { ...passed, ...change },
        ]),
      /Invalid/,
    );
});
