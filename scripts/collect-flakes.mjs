import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { nodeCases } from '../desktop/scripts/test-inventory.mjs';
import { compare } from './flaky-tests.mjs';

function one(text, pattern, label) {
  const matches = [...text.matchAll(pattern)];
  assert(matches.length === 1, `Missing or ambiguous ${label}`);
  return matches[0];
}

function tapCases(block, ids, count) {
  assert(block && ids.length === count && count > 0, 'Invalid TAP inventory');
  const titles = new Map(ids.map((id) => [id.slice(id.indexOf(' :: ') + 4), id]));
  assert(titles.size === count, 'Ambiguous inventory titles');
  const cases = [...block.matchAll(/^(not )?ok (\d+) - (.+)$/gm)].map(
    ([, failed, index, title], i) => {
      const id = titles.get(title);
      assert(id && Number(index) === i + 1, 'Unknown or repeated TAP title');
      titles.delete(title);
      return { id, outcome: failed ? 'fail' : 'pass' };
    },
  );
  const [, plan, total, passed, failed] = one(
    block,
    /^1\.\.(\d+)\n# tests (\d+)\n# suites 0\n# pass (\d+)\n# fail (\d+)\n# cancelled 0\n# skipped 0\n# todo 0\n# duration_ms [\d.]+$/gm,
    'TAP summary',
  ).map(Number);
  assert(
    !titles.size &&
      plan === count &&
      total === count &&
      passed + failed === count &&
      failed === cases.filter((c) => c.outcome === 'fail').length,
    'Inconsistent TAP summary',
  );
  return cases;
}

function verificationStep(text) {
  const start = one(text, /^npm run --no-if-present verify$/gm, 'verify command').index;
  const group = text.lastIndexOf('\n##[group]Run ', start);
  const end = text.indexOf('\n##[endgroup]\n', start);
  // Accept only reviewed step headers. The older macOS branch was inert on Ubuntu.
  // Never include unexpected environment values in errors or saved observations.
  const command = 'npm run --no-if-present verify';
  const legacy = `# Match Tauri's packaging target so Cargo can reuse macOS native dependencies.
if [ "$RUNNER_OS" = macOS ]; then
  MACOSX_DEPLOYMENT_TARGET=$(node -e 'process.stdout.write(require("./desktop/src-tauri/tauri.conf.json").bundle.macOS.minimumSystemVersion)')
  export MACOSX_DEPLOYMENT_TARGET
fi
${command}`;
  const header = text.slice(group + 1, end);
  const standard = [command, legacy].some(
    (script) =>
      header ===
      `##[group]Run ${script.split('\n')[0]}
${script}
shell: /usr/bin/bash -e {0}
env:
  CARGO_PROFILE_DEV_DEBUG: 0
  CARGO_PROFILE_TEST_DEBUG: 0
  CARGO_INCREMENTAL: 0`,
  );
  assert(group >= 0 && end > start && standard, 'Unsupported verify override or incomplete header');
  return {
    setup: text.slice(0, group + 1),
    verify: text.slice(end).split(/^##\[group\]Run /m, 1)[0],
  };
}

export function observation(job, log, workspace, inventory) {
  const normalized = log.replaceAll('\r\n', '\n');
  const text = normalized.replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z /gm, '').replace(/\x1b\[[\d;]*m/g, '');
  const { setup, verify } = verificationStep(text);
  const [, checkout] = one(
    setup,
    /^\[command\]\/usr\/bin\/git log -1 --format=%H\n([a-f0-9]{40})$/gm,
    'checkout',
  );
  const [, image] = one(setup, /^Image: ubuntu-24\.04\nVersion: ([\d.]+)$/gm, 'image');
  const [, node, npm] = one(
    verify,
    /^Source toolchain: Node (\d+\.\d+\.\d+); npm (\d+\.\d+\.\d+)$/gm,
    'toolchain',
  );
  assert(setup.includes(`/opt/hostedtoolcache/node/${node}/x64\n`), 'Missing x64 Node setup');
  const [, root, frontend] = one(
    verify,
    /^Combined inventory: rootChecks (\d+) \+ frontend (\d+) \+ Rust \d+ = \d+\/200$/gm,
    'inventory',
  );
  const blocks = verify.split(/^TAP version 13$/m);
  assert(blocks.length <= 3, 'Unexpected TAP blocks');
  const index = workspace === 'root' ? 1 : 2;
  const cases = tapCases(
    blocks[index],
    inventory(checkout, workspace),
    Number(index === 1 ? root : frontend),
  );
  return {
    run: String(job.run_id),
    attempt: String(job.run_attempt),
    job: String(job.id),
    logSha256: createHash('sha256').update(normalized).digest('hex'),
    checkout,
    workspace,
    platform: `ubuntu-24.04-x64/${image}`,
    toolchain: `node ${node} npm ${npm}`,
    options: 'verify/default',
    conclusion: job.conclusion,
    cases,
  };
}

function get(path) {
  return execFileSync(
    'gh',
    [
      'api',
      '--hostname',
      'github.com',
      '--method',
      'GET',
      `repos/tehioant/workflow-factory/${path}`,
    ],
    { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
  );
}

// A historical PR's temporary merge commit may be absent from local history.
// Read its exact tree from local objects, never check out or execute test code.
function registered(checkout, workspace) {
  const tree = JSON.parse(get(`git/commits/${checkout}`)).tree.sha;
  assert.match(tree, /^[a-f0-9]{40}$/);
  const git = (...args) =>
    execFileSync('git', ['--no-replace-objects', ...args], { encoding: 'utf8' });
  const directory = workspace === 'root' ? 'test' : 'desktop/test';
  const pattern = workspace === 'root' ? /\.test\.mjs$/ : /\.test\.(ts|mjs)$/;
  return git('ls-tree', '-rz', '--name-only', tree, '--', directory)
    .split('\0')
    .filter((path) => pattern.test(path))
    .flatMap((path) => nodeCases(git('cat-file', 'blob', `${tree}:${path}`), path));
}

export function collect(workspace, ids, read = get, inventory = registered) {
  assert(
    ['root', 'frontend'].includes(workspace) && ids.length,
    'Expected root or frontend and job IDs',
  );
  assert(new Set(ids).size === ids.length, 'Duplicate job ID');
  const records = ids.map((id) => {
    assert.match(id, /^[1-9]\d*$/, 'Invalid job ID');
    const path = `actions/jobs/${id}`;
    const job = JSON.parse(read(path));
    assert(
      String(job.id) === id &&
        job.status === 'completed' &&
        job.workflow_name === 'CI' &&
        job.name === 'Focused checks and local package (ubuntu-24.04)',
      'Unexpected job',
    );
    if (['cancelled', 'timed_out', 'skipped'].includes(job.conclusion))
      return { job: id, conclusion: job.conclusion };
    if (job.run_attempt > 1) {
      assert(
        Number.isSafeInteger(job.run_id) && Number.isSafeInteger(job.run_attempt),
        'Invalid job attempt',
      );
      const attempt = JSON.parse(read(`actions/runs/${job.run_id}/attempts/${job.run_attempt}`));
      assert(
        Date.parse(job.started_at) >= Date.parse(attempt.run_started_at),
        'Refusing carried job from earlier attempt',
      );
    }
    const steps = job.steps.filter(
      (s) => s.name === 'Verify source (including the 200-case aggregate test gate)',
    );
    assert(
      steps.length === 1 && ['success', 'failure'].includes(steps[0].conclusion),
      'Missing or incomplete source step',
    );
    const record = observation(job, read(`${path}/logs`), workspace, inventory);
    assert(
      !record.cases.some((c) => c.outcome === 'fail') ||
        (steps[0].conclusion === 'failure' && job.conclusion === 'failure'),
      'Conflicting job verdict',
    );
    return record;
  });
  return { records, report: compare(records) };
}

if (import.meta.main) {
  const [workspace, file, ...ids] = process.argv.slice(2);
  const { records, report } = collect(workspace, ids);
  writeFileSync(file, JSON.stringify(records, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  console.log(JSON.stringify(report, null, 2));
}
