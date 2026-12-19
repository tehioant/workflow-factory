import { collect, observation } from '../scripts/collect-flakes.mjs';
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
const job = {
  id: 20,
  run_id: 10,
  run_attempt: 1,
  workflow_name: 'CI',
  name: 'Focused checks and local package (ubuntu-24.04)',
  status: 'completed',
  conclusion: 'failure',
  steps: [
    { name: 'Verify source (including the 200-case aggregate test gate)', conclusion: 'failure' },
  ],
};
const sample = `Image: ubuntu-24.04
Version: 20261129.29.1
[command]/usr/bin/git log -1 --format=%H
${failed.checkout}
Found in cache @ /opt/hostedtoolcache/node/24.22.3/x64
##[group]Run npm run --no-if-present verify
npm run --no-if-present verify
shell: /usr/bin/bash -e {0}
env:
  CARGO_PROFILE_DEV_DEBUG: 0
  CARGO_PROFILE_TEST_DEBUG: 0
  CARGO_INCREMENTAL: 0
##[endgroup]
Source toolchain: Node 24.22.3; npm 11.19.1
Combined inventory: rootChecks 1 + frontend 1 + Rust 1 = 3/200
TAP version 13
# Subtest: example
not ok 1 - example
1..1
# tests 1
# suites 0
# pass 0
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 2
##[group]Run other
TAP version 13`;
const inventory = () => [failed.cases[0].id];

test('Actions import binds complete TAP to the tested checkout, not the PR head', () => {
  const first = observation(job, sample, 'root', inventory);
  assert.deepEqual(first.cases, failed.cases);
  assert.equal(first.checkout, failed.checkout);
  assert.equal(first.platform, 'ubuntu-24.04-x64/20261129.29.1');
  const green = sample
    .replace('not ok', 'ok')
    .replace('pass 0', 'pass 1')
    .replace('fail 1', 'fail 0');
  const second = observation({ ...job, id: 21, run_attempt: 2 }, green, 'root', inventory);
  const mixed = compare([first, second]);
  assert.equal(mixed.groups[0].status, 'suspected');
  assert.deepEqual(mixed.triage, [
    {
      group: 0,
      owner: null,
      issue: null,
      state: 'suspected',
      logs: [first.logSha256, second.logSha256],
    },
  ]);
  assert.deepEqual(compare([first]).triage, []);
  assert.equal(
    observation(job, sample.replaceAll('\n', '\r\n'), 'root', inventory).logSha256,
    first.logSha256,
  );
  const combined = green.replace(
    '##[group]Run other',
    green.slice(green.indexOf('TAP version 13'), green.indexOf('##[group]Run other')) +
      '##[group]Run other',
  );
  const front = observation(job, combined, 'frontend', (_, workspace) => [
    `${workspace} :: example`,
  ]);
  assert.deepEqual(front.cases, [{ id: 'frontend :: example', outcome: 'pass' }]);
  for (const setting of [
    'TZ: UTC',
    'UV_THREADPOOL_SIZE: 8',
    'NODE_OPTIONS: --test-only',
    'OTHER: redacted',
  ]) {
    const changed = combined.replace('env:', `env:\n  ${setting}`);
    assert.throws(() => observation(job, changed, 'root', inventory), /override/);
  }
  for (const changed of [
    sample.replace('CARGO_INCREMENTAL: 0', 'CARGO_INCREMENTAL: 1'),
    sample.replace('\nnpm run', '\nexport TZ=UTC\nnpm run'),
  ]) {
    assert.throws(() => observation(job, changed, 'root', inventory), /override/);
  }
  assert.throws(() => observation(job, sample, 'frontend', inventory), /TAP/);
  assert.throws(
    () => observation(job, sample.replace('fail 1', 'fail 0'), 'root', inventory),
    /summary/,
  );
  assert.throws(() => observation(job, sample, 'root', () => ['other :: different']), /title/);
  assert.throws(
    () => observation(job, sample, 'root', () => ['one :: example', 'two :: example']),
    /inventory/,
  );
});
test('collection uses only the requested CI job, excluding cancelled evidence without downloading it', () => {
  const calls = [];
  const get = (path) => {
    calls.push(path);
    if (path === 'actions/jobs/20') return JSON.stringify(job);
    if (path === 'actions/jobs/20/logs') return sample;
    if (path === 'actions/jobs/31')
      return JSON.stringify({ ...job, id: 31, run_attempt: 2, started_at: '2026-01-01T10:00:00Z' });
    if (path === 'actions/runs/10/attempts/2')
      return JSON.stringify({ run_started_at: '2026-01-01T10:01:00Z' });
    if (path === 'actions/jobs/30')
      return JSON.stringify({ ...job, id: 30, conclusion: 'cancelled' });
    assert.fail('Unexpected GitHub request');
  };
  const { records, report } = collect('root', ['20', '30'], get, inventory);
  assert.deepEqual(calls, ['actions/jobs/20', 'actions/jobs/20/logs', 'actions/jobs/30']);
  assert.equal(report.excluded, 1);
  assert.throws(() => collect('root', ['31'], get, inventory), /carried/);
  assert.equal(records[0].cases[0].outcome, 'fail');
  assert.throws(() => collect('root', ['20', '20'], get, inventory), /Duplicate/);
  assert.throws(() => collect('root', ['20/../../issues'], get, inventory), /job ID/);
  for (const change of [
    { id: 22 },
    { workflow_name: 'Security' },
    { steps: [] },
    { status: 'in_progress' },
  ]) {
    assert.throws(
      () => collect('root', ['20'], () => JSON.stringify({ ...job, ...change }), inventory),
      /job|step/,
    );
  }
});
