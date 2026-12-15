import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const repo = 'tehioant/workflow-factory';
const url = `https://github.com/${repo}`;
const ci = '.github/workflows/ci.yml';
const security = '.github/workflows/security.yml';
const coverage = 'Focused editor and provider coverage';
const ubuntu = 'Focused checks and local package (ubuntu-24.04)';
const mac = 'Focused checks and local package (macos-15)';
const intel = 'Focused checks and local package (macos-15-intel)';
const legacy = '71dc9119be5c04a3dbedf8e1ca8f407673fa0bba';
const lint = 'e01b9528ec1c9992f578e8c860c89b2bcfa938b4';
const budget = 'ceb9cbb6e53a99d41cf0d7872371cd6ec3a50d48';

// Git tree IDs of .github/workflows at integration. Review changes, never infer gates from passes.
const matrices = new Map([
  [legacy, [ubuntu, mac, intel]],
  ['a3e7c07431ea170357dc7a1c817ce072f8e35954', [ubuntu, mac, intel]],
  ['0abec5f52be9debee75e4abcc71d3b07e0a23a77', [ubuntu, mac]],
  ['44c6ac8b598e763dd85d455cda80ea6fdc3e3c0b', [ubuntu, mac]],
  ['5e90d5b828038744d5cfae3e0d3df43855739d66', [ubuntu, mac, coverage]],
  ['8d84965010f7a9bd909610f6f410ffc24271bb01', [ubuntu, coverage]],
  [lint, [ubuntu, coverage]],
  [budget, [ubuntu, coverage]],
]);

function required({ workflows, sha }) {
  const names = matrices.get(workflows);
  assert(names, `Unreviewed workflow tree: ${workflows}`);
  // Coverage was introduced here but only required on subsequent changes.
  return sha === '9629f82428b3d0edf8f526ae040fdec4fd5bd029' ? [ubuntu, mac] : names;
}

function steps(name, workflows) {
  if (name === coverage)
    return ['Enforce focused frontend coverage', 'Enforce focused provider coverage'];
  return [
    workflows === legacy
      ? 'All focused tests with one repository-wide 200-case gate'
      : 'Verify source (including the 200-case aggregate test gate)',
    'Compile and package bundled desktop assets (no launch or upload)',
    ...([lint, budget].includes(workflows) ? ['Lint GitHub Actions workflows'] : []),
    ...(workflows === budget ? ['Check frontend bundle budget'] : []),
  ];
}

function timestamp(value) {
  return typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(value)
    ? Date.parse(value)
    : NaN;
}

function matches(change, run) {
  return (
    run.head === change.head &&
    run.branch === change.branch &&
    run.event === (change.pr ? 'pull_request' : 'push')
  );
}

function lane(change, name) {
  const path = name === coverage ? security : ci;
  const runs = change.runs.filter((run) => run.path === path && matches(change, run));
  if (runs.length !== 1) return { name, reason: 'missing or ambiguous run' };
  const [run] = runs;
  const jobs = run.jobs.filter((job) => job.name === name).sort((a, b) => b.attempt - a.attempt);
  const [job] = jobs;
  if (!job) return { name, reason: 'missing job' };
  assert(
    job.attempt <= run.attempt && new Set(jobs.map((j) => j.attempt)).size === jobs.length,
    'Invalid or duplicate job attempt',
  );
  // GitHub may copy a successful interval under a fresh check ID on retry.
  const original = jobs.findLast(
    (j) => j.start === job.start && j.end === job.end && j.result === job.result,
  );
  const evidence = {
    name,
    start: job.start,
    end: job.end,
    attempt: original.attempt,
    source: `${url}/actions/runs/${run.id}/job/${original.id}`,
    check: `${url}/actions/runs/${run.id}/job/${job.id}`,
  };
  const start = timestamp(job.start);
  const end = timestamp(job.end);
  if (!(start <= end) || (change.pr && !(end < timestamp(change.merged)))) {
    return { ...evidence, reason: 'missing, invalid or late interval' };
  }
  const outcomes = [job.result, job.check, ...(path === ci ? [run.result] : [])];
  if (outcomes.some((result) => result && result !== 'success'))
    return { ...evidence, reason: 'non-green' };
  if (
    !outcomes.every((result) => result === 'success') ||
    !steps(name, change.workflows).every(
      (step) => job.steps.includes(step) && original.steps.includes(step),
    )
  ) {
    return { ...evidence, reason: 'missing check or required step' };
  }
  return evidence;
}

function observe(change) {
  const { sha, head, pr, merged, branch } = change;
  assert.match(sha, /^[a-f0-9]{40}$/);
  assert.match(head, /^[a-f0-9]{40}$/);
  assert(
    pr === null
      ? head === sha && branch === 'main' && merged === null
      : Number.isSafeInteger(pr) && pr > 0 && branch,
  );
  const jobs = required(change).map((name) => lane(change, name));
  let outcome = 'passed';
  if (jobs.some((job) => job.reason === 'non-green')) outcome = 'nonGreen';
  else if (jobs.some((job) => job.reason)) outcome = 'missing';
  const first = Math.min(...jobs.map((job) => timestamp(job.start)));
  const last = Math.max(...jobs.map((job) => timestamp(job.end)));
  return {
    integration: `${url}/commit/${sha}`,
    pr,
    merged,
    candidate: `${url}/commit/${head}`,
    outcome,
    jobs,
    seconds: outcome === 'passed' ? (last - first) / 1000 : null,
  };
}

export function report(window) {
  assert.equal(window.length, 20, 'Expected exactly 20 changes');
  assert.equal(new Set(window.map((c) => c.sha)).size, 20, 'Duplicate integration');
  const runs = window.flatMap((change) => change.runs);
  const jobs = runs.flatMap((run) => run.jobs);
  assert.equal(new Set(runs.map((run) => run.id)).size, runs.length, 'Duplicate run');
  assert.equal(new Set(jobs.map((job) => job.id)).size, jobs.length, 'Duplicate job');
  const changes = window.map(observe);
  const adoption = { passed: 0, nonGreen: 0, missing: 0, target: 16 };
  const ubuntuOnlySeconds = [];
  for (const change of changes) {
    adoption[change.outcome]++;
    if (change.seconds !== null && !change.jobs.some((j) => j.name === mac))
      ubuntuOnlySeconds.push(change.seconds);
  }
  adoption.met = adoption.passed >= adoption.target;
  const sorted = ubuntuOnlySeconds.toSorted((a, b) => a - b);
  const medianSeconds = sorted.length === 20 ? (sorted[9] + sorted[10]) / 2 : null;
  return {
    adoption,
    observations: adoption.passed,
    missingObservations: 20 - adoption.passed,
    ubuntuOnlySeconds,
    medianSeconds,
    underTenMinutes: medianSeconds === null ? null : medianSeconds < 600,
    changes,
  };
}

function get(path) {
  const args = ['api', '--hostname', 'github.com', '--method', 'GET', `repos/${repo}/${path}`];
  return JSON.parse(execFileSync('gh', args, { maxBuffer: 8 * 1024 * 1024 }));
}

function complete(response, key) {
  const entries = response[key];
  assert.equal(entries.length, response.total_count, `incomplete ${key}`);
  assert.equal(new Set(entries.map((item) => item.id)).size, entries.length, `duplicate ${key}`);
  return entries;
}

// The run endpoint describes the latest attempt, which can postdate the merge.
// Freeze both the conclusion and the job history at the last eligible attempt.
function atMerge(raw, merged, read) {
  let snapshot = raw;
  while (merged && snapshot.run_attempt > 1) {
    const start = timestamp(snapshot.run_started_at);
    assert(Number.isFinite(start), 'Missing retry start');
    if (start < timestamp(merged)) break;
    const attempt = snapshot.run_attempt - 1;
    snapshot = read(`actions/runs/${raw.id}/attempts/${attempt}`);
    assert(
      snapshot.id === raw.id &&
        snapshot.head_sha === raw.head_sha &&
        snapshot.run_attempt === attempt,
      'Mismatched attempt',
    );
  }
  return snapshot;
}

export function collectChange(sha, workflows, read) {
  const pulls = read(`commits/${sha}/pulls?per_page=100`);
  assert(pulls.length < 100, 'Potentially truncated PR list');
  const merged = pulls.filter(
    (pr) => pr.merge_commit_sha === sha && pr.base.ref === 'main' && pr.merged_at,
  );
  assert(merged.length <= 1, 'Ambiguous integration');
  const [pr] = merged;
  const head = pr ? pr.head.sha : sha;
  const change = {
    sha,
    workflows,
    head,
    branch: pr ? pr.head.ref : 'main',
    pr: pr?.number ?? null,
    merged: pr?.merged_at ?? null,
    runs: [],
  };
  const names = required(change);
  const runs = complete(read(`actions/runs?head_sha=${head}&per_page=100`), 'workflow_runs');
  const filter = runs.some((run) => run.run_attempt > 1) ? 'filter=all&' : '';
  const checks = complete(read(`commits/${head}/check-runs?${filter}per_page=100`), 'check_runs');
  for (const raw of runs) {
    const run = {
      id: raw.id,
      path: raw.path,
      head: raw.head_sha,
      branch: raw.head_branch,
      event: raw.event,
      jobs: [],
    };
    if (!matches(change, run)) continue;
    if (run.path !== ci && !(run.path === security && names.includes(coverage))) continue;
    if (pr && raw.pull_requests.length && !raw.pull_requests.some((p) => p.number === pr.number))
      continue;
    const snapshot = atMerge(raw, change.merged, read);
    run.attempt = snapshot.run_attempt;
    run.result = snapshot.conclusion;
    for (let attempt = 1; attempt <= run.attempt; attempt++) {
      const page = read(`actions/runs/${run.id}/attempts/${attempt}/jobs?per_page=100`);
      for (const job of complete(page, 'jobs')) {
        if (!names.includes(job.name)) continue;
        assert(
          job.run_id === run.id && job.run_attempt === attempt && job.head_sha === head,
          'Mismatched job',
        );
        const check = checks.find(
          (c) =>
            c.id === job.id &&
            c.head_sha === head &&
            c.name === job.name &&
            c.details_url === `${url}/actions/runs/${run.id}/job/${job.id}`,
        );
        const gate = steps(job.name, workflows);
        run.jobs.push({
          id: job.id,
          attempt,
          name: job.name,
          start: job.started_at,
          end: job.completed_at,
          result: job.conclusion,
          check: check?.conclusion ?? null,
          steps: (job.steps ?? [])
            .filter((s) => gate.includes(s.name) && s.conclusion === 'success')
            .map((s) => s.name),
        });
      }
    }
    change.runs.push(run);
  }
  return change;
}

export function collect(read = get) {
  const tip = read('git/ref/heads/main').object.sha;
  assert.match(tip, /^[a-f0-9]{40}$/);
  const git = (...args) =>
    execFileSync('git', ['--no-replace-objects', ...args], { encoding: 'utf8' }).trim();
  // Path-limited first-parent history omits commits with no tree change.
  const history = git('rev-list', '--first-parent', '-20', tip, '--', ':/').split('\n');
  assert.equal(history.length, 20, 'Need local main history through 20 integrations');
  return history.map((sha) =>
    collectChange(sha, git('rev-parse', `${sha}:.github/workflows`), read),
  );
}

if (import.meta.main) {
  const [mode, file, ...extra] = process.argv.slice(2);
  assert(
    ['collect', 'replay'].includes(mode) && file && !extra.length,
    'Usage: node scripts/ci-window.mjs collect|replay FILE',
  );
  const window = mode === 'collect' ? collect() : JSON.parse(readFileSync(file, 'utf8'));
  const result = report(window);
  if (mode === 'collect')
    writeFileSync(file, `${JSON.stringify(window, null, 2)}\n`, { flag: 'wx' });
  console.log(JSON.stringify(result, null, 2));
}
