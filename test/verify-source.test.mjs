import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { verifySource } from '../desktop/scripts/verify-source.mjs';

const root = dirname(fileURLToPath(new URL('../package.json', import.meta.url)));
const desktop = join(root, 'desktop');
const nodeVersion = readFileSync(join(root, '.node-version'), 'utf8').trim();
const npmVersion = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).packageManager.slice('npm@'.length);
const npmExecPath = join(root, 'fake npm', 'npm-cli.js');
const versionProbe = ['npm', ['--version'], root];
const lifecycleProbe = [process.execPath, [npmExecPath, '--version'], root];

function fakeRunner(t, response) {
  const calls = [];
  const run = (program, args, { cwd }) => {
    calls.push([program, args, cwd]);
    return response(program, args);
  };
  const log = t.mock.method(console, 'log', () => {});
  const error = t.mock.method(console, 'error', () => {});
  return { calls, run, log, error };
}

const versionResult = { status: 0, stdout: `${npmVersion}\n` };
const ok = { status: 0 };

test('matching Node and npm report versions and run the complete required source sequence', t => {
  const { calls, run, log } = fakeRunner(t, (_program, args) => args.at(-1) === '--version' ? versionResult : ok);
  assert.equal(verifySource({ nodeVersion, npmExecPath: '', run, toolchainOnly: true }), 0);
  assert.deepEqual(calls.splice(0), [versionProbe]);
  assert.equal(log.mock.calls[0].arguments[0], `Source toolchain: Node ${nodeVersion}; npm ${npmVersion}`);

  assert.equal(verifySource({ nodeVersion, npmExecPath, run }), 0);
  assert.deepEqual(calls, [
    lifecycleProbe,
    [process.execPath, [npmExecPath, 'run', '--no-if-present', 'format:check'], root],
    [process.execPath, [npmExecPath, 'run', '--no-if-present', 'lint'], root],
    [process.execPath, [npmExecPath, 'run', '--no-if-present', 'check'], desktop],
    [process.execPath, [npmExecPath, 'run', '--no-if-present', 'build'], desktop],
    ['cargo', ['fmt', '--all', '--check'], desktop],
    ['cargo', ['clippy', '--workspace', '--all-targets', '--locked', '--', '-D', 'warnings'], desktop],
    ['cargo', ['run', '-p', 'workflow-engine', '--locked', '--bin', 'export-types', '--', '--check'], desktop],
    [process.execPath, [npmExecPath, 'run', '--no-if-present', 'test'], root],
  ]);
});

test('formatting failure stops verification before lint and build', t => {
  const { calls, run, error } = fakeRunner(t, (_program, args) =>
    args.at(-1) === '--version' ? versionResult : { status: 1 });
  assert.equal(verifySource({ nodeVersion, npmExecPath, run }), 1);
  assert.deepEqual(calls, [lifecycleProbe, [process.execPath, [npmExecPath, 'run', '--no-if-present', 'format:check'], root]]);
  assert.match(error.mock.calls[0].arguments[0], /npm run --no-if-present format:check.*exit 1/);
});

test('Node and npm mismatches refuse admission before any source stage', t => {
  const { calls, run, error } = fakeRunner(t, program =>
    program === 'npm' ? versionResult : { status: 0, stdout: '1.2.3\n' });
  assert.equal(verifySource({ nodeVersion: '1.2.3', npmExecPath, run }), 1);
  assert.deepEqual(calls, []);
  assert.match(error.mock.calls[0].arguments[0], /Node.*1\.2\.3.*\.node-version/);

  assert.equal(verifySource({ nodeVersion, npmExecPath, run }), 1);
  assert.deepEqual(calls, [lifecycleProbe]);
  assert.match(error.mock.calls[1].arguments[0], /npm.*1\.2\.3.*package\.json/);
});

test('required stage failures preserve exit status and stop; missing commands also fail closed', t => {
  const outcomes = [{ status: 17 }, { status: null, error: new Error('spawn cargo ENOENT') }];
  let lintStatus = 2;
  let checkMissing = true;
  const { calls, run, error } = fakeRunner(t, (_program, args) => {
    if (args[0] === '--version') return versionResult;
    if (args.at(-1) === 'lint') return { status: lintStatus };
    if (args.at(-1) === 'check' && checkMissing) return { status: 1 };
    if (args[0] === 'clippy') return outcomes.shift();
    return ok;
  });
  const options = { nodeVersion, npmExecPath: '', run };
  const prefix = [
    versionProbe,
    ['npm', ['run', '--no-if-present', 'format:check'], root],
    ['npm', ['run', '--no-if-present', 'lint'], root],
    ['npm', ['run', '--no-if-present', 'check'], desktop],
    ['npm', ['run', '--no-if-present', 'build'], desktop],
    ['cargo', ['fmt', '--all', '--check'], desktop],
    ['cargo', ['clippy', '--workspace', '--all-targets', '--locked', '--', '-D', 'warnings'], desktop],
  ];
  assert.equal(verifySource(options), 2);
  assert.deepEqual(calls.splice(0), prefix.slice(0, 3));
  assert.match(error.mock.calls[0].arguments[0], /npm run --no-if-present lint.*exit 2/);

  lintStatus = 0;
  assert.equal(verifySource(options), 1);
  assert.deepEqual(calls.splice(0), prefix.slice(0, 4));
  assert.match(error.mock.calls[1].arguments[0], /npm run --no-if-present check.*exit 1/);

  checkMissing = false;
  assert.equal(verifySource(options), 17);
  assert.deepEqual(calls.splice(0), prefix);
  assert.match(error.mock.calls[2].arguments[0], /cargo clippy.*17/);
  assert.equal(verifySource(options), 1);
  assert.deepEqual(calls, prefix);
  assert.match(error.mock.calls[3].arguments[0], /cargo clippy.*ENOENT/);
});
