import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const scripts = fileURLToPath(new URL('../scripts/', import.meta.url));
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'workflow-factory-release-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function run(cwd, program, args, input) {
  const env = {
    PATH: process.env.PATH,
    HOME: cwd,
    GIT_CONFIG_NOSYSTEM: '1',
    PYTHONNOUSERSITE: '1',
  };
  const result = spawnSync(program, args, { cwd, env, encoding: 'utf8', input });
  if (result.error) throw result.error;
  return result;
}
function ok(cwd, program, args, input) {
  const result = run(cwd, program, args, input);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

test('release planning is deterministic over explicit first-parent commits', (t) => {
  const cwd = fixture(t);
  const git = (...args) =>
    ok(cwd, 'git', [
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.invalid',
      '-c',
      'commit.gpgsign=false',
      '-c',
      'core.hooksPath=/dev/null',
      ...args,
    ]).trim();
  const commit = (...args) => {
    git('commit', '--allow-empty', '-q', ...args);
    return git('rev-parse', 'HEAD');
  };
  git('init', '-q', '-b', 'main', '--object-format=sha1', '--template=');
  const base = commit('-m', 'chore: fixture baseline');
  const patch = commit('-m', 'fix(core): retain status');
  git('checkout', '-q', '-b', 'topic');
  const side = commit('-m', 'feat!: should not count from a side branch');
  git('checkout', '-q', 'main');
  const feature = commit('-m', 'feat: add release preview');
  git('merge', '-q', '--no-ff', 'topic', '-m', 'chore: integrate topic');
  const head = commit(
    '-m',
    'fix(api): change interface',
    '-m',
    'BREAKING CHANGE: replace old field',
  );
  const cli = (previous, candidate) => [
    join(scripts, 'release_plan.py'),
    '--base',
    previous,
    '--head',
    candidate,
    '--version',
    '0.1.9',
  ];
  const before = git('show-ref');
  const text = ok(cwd, 'python3', cli(base, head));
  assert.equal(ok(cwd, 'python3', cli(base, head)), text);
  const plan = JSON.parse(text);
  assert.equal(plan.nextVersion, '1.0.0');
  assert.equal(plan.source.commit, head);
  assert.equal(plan.source.tree, git('rev-parse', 'HEAD^{tree}'));
  assert.match(plan.changelog, /add release preview/);
  assert.match(plan.changelog, /BREAKING CHANGE: replace old field/);
  assert.doesNotMatch(plan.changelog, /side branch/);
  assert.equal(JSON.parse(ok(cwd, 'python3', cli(base, patch))).nextVersion, '0.1.10');
  assert.equal(JSON.parse(ok(cwd, 'python3', cli(base, feature))).nextVersion, '0.2.0');
  assert.equal(JSON.parse(ok(cwd, 'python3', cli(head, head))).nextVersion, null);
  assert.notEqual(run(cwd, 'python3', cli('HEAD', head)).status, 0);
  const rejected = run(cwd, 'python3', cli(side, head));
  assert.notEqual(rejected.status, 0);
  assert.match(rejected.stderr, /first-parent/);
  assert.equal(git('show-ref'), before);
  assert.equal(git('status', '--porcelain'), '');
});
