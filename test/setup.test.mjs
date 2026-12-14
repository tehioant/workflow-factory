import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { setup } from '../scripts/setup.mjs';

const root = fileURLToPath(new URL('../', import.meta.url)).slice(0, -1);
const rust = readFileSync(`${root}/desktop/rust-toolchain.toml`, 'utf8').match(
  /channel = "([^"]+)"/,
)[1];
const npm = JSON.parse(readFileSync(`${root}/package.json`, 'utf8')).packageManager.slice(4);
const cli = '/pinned/npm-cli.js';
const ci = [
  process.execPath,
  cli,
  'ci',
  '--ignore-scripts',
  '--no-audit',
  '--no-fund',
  '--include=dev',
];
function probe(platform, reject = '') {
  const calls = [];
  const host = platform === 'linux' ? 'x86_64-unknown-linux-gnu' : 'aarch64-apple-darwin';
  const run = (program, args, { cwd, env }) => {
    if (program === 'rustc' || program === 'cargo') {
      assert.equal(env?.RUSTUP_AUTO_INSTALL, '0', 'setup must disable rustup auto-install');
    }
    calls.push([cwd, program, ...args]);
    const key = program === process.execPath ? args[1] : program;
    if (key === reject || args[0] === reject) return { status: 17 };
    if (reject === 'pin' && key === 'cargo') return { status: 0, stdout: 'cargo 0.0.0 (wrong)' };
    const stdout =
      {
        '--version': npm,
        rustc: `rustc ${rust} (hash date)\nhost: ${host}\n`,
        cargo: `cargo ${rust} (hash date)`,
      }[key] ?? '';
    return { status: 0, stdout };
  };
  const status = setup({ run, platform, npmExecPath: cli });
  return { status, calls, host };
}

test('setup prepares only locked host dependencies after native preflight', (t) => {
  t.mock.method(console, 'log', () => {});
  for (const platform of ['darwin', 'linux']) {
    const { calls, status, host } = probe(platform);
    assert.equal(status, 0);
    assert.deepEqual(calls[0], [root, process.execPath, cli, '--version']);
    assert.ok(calls.some(([, cmd]) => cmd === (platform === 'linux' ? 'pkg-config' : 'xcrun')));
    assert.deepEqual(
      calls.filter((c) => c.includes('fetch') || c.includes('ci')),
      [
        [`${root}/desktop`, 'cargo', 'fetch', '--locked', '--target', host],
        [root, ...ci],
        [`${root}/desktop`, ...ci],
      ],
    );
    assert.ok(
      !calls.some((c) => c.some((arg) => ['docker', 'start', 'test', 'verify'].includes(arg))),
    );
  }
});

test('setup stops at the first missing prerequisite or failed dependency step', (t) => {
  t.mock.method(console, 'log', () => {});
  const error = t.mock.method(console, 'error', () => {});
  const mismatch = probe('linux', 'pin');
  assert.notEqual(mismatch.status, 0);
  assert.deepEqual(mismatch.calls.at(-1), [`${root}/desktop`, 'cargo', '--version']);
  for (const key of ['python3', 'rustc', 'pkg-config', 'xcrun', 'fetch', 'ci']) {
    const { status, calls } = probe(key === 'xcrun' ? 'darwin' : 'linux', key);
    assert.notEqual(status, 0);
    assert.ok(calls.at(-1).includes(key));
    assert.ok(error.mock.calls.at(-1).arguments.join(' ').includes(key));
    if (key === 'ci') assert.equal(calls.at(-1)[0], root);
    if (key !== 'ci' && key !== 'fetch')
      assert.ok(!calls.some((c) => c.includes('fetch') || c.includes('ci')));
  }
});
