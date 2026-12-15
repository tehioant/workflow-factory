import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { collectChange, report } from '../scripts/ci-window.mjs';

const baseline = () => JSON.parse(readFileSync('test/fixtures/ci-window.json', 'utf8'));

test('CI adoption replays the audited first-parent window without pooling unlike gates', () => {
  const result = report(baseline());
  assert.deepEqual(result.adoption, {
    passed: 11,
    nonGreen: 3,
    missing: 6,
    target: 16,
    met: false,
  });
  assert.deepEqual(result.ubuntuOnlySeconds, [120, 111, 236]);
  assert.equal(result.medianSeconds, null);
  assert.equal(result.missingObservations, 9);
  assert.deepEqual(
    result.changes.map((change) => change.seconds),
    [120, 111, 236, 478, 138, 118, 169, 149, 121, 122, 1277, ...Array(9).fill(null)],
  );
});

const findPR = (window, number) => window.find((change) => change.pr === number);
const packageRun = (change) => change.runs.find((run) => run.path.endsWith('/ci.yml'));

test('Partial retries preserve carried starts and replace the failed lane, not the whole span', () => {
  const window = baseline();
  const run = packageRun(findPR(window, 61));
  const change = findPR(report(window).changes, 61);
  assert.deepEqual(
    change.jobs.map((j) => j.attempt),
    [1, 2, 1],
  );
  assert.match(change.jobs[0].source, /150369215900$/);
  assert.equal(change.seconds, 1277);
  run.jobs.find((j) => j.attempt === 2 && j.name.endsWith('(macos-15)')).result = 'failure';
  assert.equal(findPR(report(window).changes, 61).outcome, 'nonGreen');
});

test('A late finish, absent step or push cannot complete a PR gate, even with green checks', () => {
  for (const mutate of [
    (run, change) => {
      run.jobs[0].end = new Date(Date.parse(change.merged) + 1000)
        .toISOString()
        .replace('.000', '');
    },
    (run) => {
      run.jobs[0].steps = [];
    },
    (run) => {
      run.event = 'push';
    },
    (run) => {
      run.head = '0'.repeat(40);
    },
  ]) {
    const window = baseline();
    const row = findPR(window, 74);
    mutate(packageRun(row), row);
    const change = findPR(report(window).changes, 74);
    assert.equal(change.outcome, 'missing');
    assert.equal(change.seconds, null);
  }
  const window = baseline();
  const jobs = packageRun(findPR(window, 61)).jobs;
  jobs[1].id = jobs[0].id;
  assert.throws(() => report(window), /Duplicate job/);
  window[19] = window[0];
  assert.throws(() => report(window), /Duplicate integration/);
});

test('Direct pushes need 16 passes for adoption but 20 comparable spans for a strict median', () => {
  const template = findPR(baseline(), 74);
  const window = Array.from({ length: 20 }, (_, i) => {
    const sha = i.toString(16).padStart(40, 'a');
    const row = {
      ...structuredClone(template),
      sha,
      head: sha,
      pr: null,
      merged: null,
      branch: 'main',
    };
    for (const run of row.runs) {
      Object.assign(run, { event: 'push', branch: 'main', head: sha, id: run.id + 1000 * i });
      for (const job of run.jobs)
        Object.assign(job, {
          id: job.id + 1000 * i,
          start: '2026-12-01T10:00:00Z',
          end: '2026-12-01T10:10:00Z',
        });
    }
    return row;
  });
  const row = window[0];
  row.workflows = 'ceb9cbb6e53a99d41cf0d7872371cd6ec3a50d48';
  assert.equal(report(window).changes[0].outcome, 'missing');
  packageRun(row).jobs[0].steps.push('Check frontend bundle budget');
  assert.equal(report(window).medianSeconds, 600);
  assert.equal(report(window).underTenMinutes, false);
  for (const row of window.slice(16)) row.runs = [];
  assert.equal(report(window).adoption.met, true);
  assert.equal(report(window).medianSeconds, null);
  window[15].runs = [];
  assert.equal(report(window).adoption.met, false);
});

test('GitHub collection selects exact main PR metadata, rejects truncated run lists', () => {
  const { sha, head, branch, pr, merged, workflows } = findPR(baseline(), 74);
  const pull = {
    number: pr,
    merge_commit_sha: sha,
    merged_at: merged,
    base: { ref: 'main' },
    head: { sha: head, ref: branch },
  };
  const runs = {
    total_count: 1,
    workflow_runs: [
      { event: 'push', head_sha: head, head_branch: branch, path: '.github/workflows/ci.yml' },
    ],
  };
  const responses = new Map([
    [`commits/${sha}/pulls?per_page=100`, [pull]],
    [`actions/runs?head_sha=${head}&per_page=100`, runs],
    [`commits/${head}/check-runs?per_page=100`, { total_count: 0, check_runs: [] }],
  ]);
  const collect = () =>
    collectChange(sha, workflows, (path) => {
      assert(responses.has(path), path);
      return responses.get(path);
    });
  assert.deepEqual(collect(), { sha, head, branch, pr, merged, workflows, runs: [] });
  const expected = packageRun(findPR(baseline(), 74));
  const [job] = expected.jobs;
  runs.workflow_runs.push({
    id: expected.id,
    event: 'pull_request',
    path: expected.path,
    head_sha: head,
    head_branch: branch,
    run_attempt: 1,
    conclusion: 'success',
    pull_requests: [],
  });
  runs.total_count++;
  responses.set(`actions/runs/${expected.id}/attempts/1/jobs?per_page=100`, {
    total_count: 1,
    jobs: [
      {
        id: job.id,
        name: job.name,
        head_sha: head,
        run_id: expected.id,
        run_attempt: 1,
        started_at: job.start,
        completed_at: job.end,
        conclusion: 'success',
        steps: job.steps.map((name) => ({ name, conclusion: 'success' })),
      },
    ],
  });
  responses.set(`commits/${head}/check-runs?per_page=100`, {
    total_count: 1,
    check_runs: [
      {
        id: job.id,
        name: job.name,
        head_sha: head,
        conclusion: 'success',
        details_url: `https://github.com/tehioant/workflow-factory/actions/runs/${expected.id}/job/${job.id}`,
      },
    ],
  });
  assert.deepEqual(collect().runs, [expected]);
  runs.total_count++;
  assert.throws(collect, /incomplete/);
  runs.total_count--;

  // A later rerun must neither erase a pass nor rehabilitate a failed PR.
  const latest = runs.workflow_runs[1];
  const before = { ...latest, run_started_at: job.start };
  responses.set(`actions/runs/${expected.id}/attempts/1`, before);
  const late = structuredClone(
    responses.get(`actions/runs/${expected.id}/attempts/1/jobs?per_page=100`),
  );
  Object.assign(late.jobs[0], { id: 1, run_attempt: 2, started_at: merged, completed_at: merged });
  responses.set(`actions/runs/${expected.id}/attempts/2/jobs?per_page=100`, late);
  const originalChecks = responses.get(`commits/${head}/check-runs?per_page=100`);
  responses.set(`commits/${head}/check-runs?filter=all&per_page=100`, originalChecks);
  Object.assign(latest, { run_attempt: 2, run_started_at: merged, conclusion: 'failure' });
  assert.deepEqual(collect().runs, [expected]);
  before.conclusion = 'failure';
  latest.conclusion = 'success';
  const window = baseline();
  const row = findPR(window, 74);
  row.runs = [row.runs[0], ...collect().runs];
  assert.equal(findPR(report(window).changes, 74).outcome, 'nonGreen');
});
