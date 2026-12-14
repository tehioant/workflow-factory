import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolve } from 'node:path';
import { timeVerify } from '../scripts/time-verify.mjs';

function measure(result) {
  const probes = new Map([
    ['git rev-parse HEAD HEAD^{tree}', 'revision\ntree'],
    ['git status --porcelain --untracked-files=normal', '?? local'],
    ['npm --version', '11.19.1'],
    ['cargo --version', 'cargo fixture'],
    ['rustc --version', 'rustc fixture'],
  ]);
  let ticks = 100;
  const calls = [];
  const receipt = timeVerify('warm dependencies; cold target', {
    now: () => ticks,
    run(program, args, options) {
      const command = [program, ...args].join(' ');
      if (probes.has(command)) {
        assert.equal(options.cwd, resolve(['cargo', 'rustc'].includes(program) ? 'desktop' : '.'));
        ticks += 20;
        return { status: 0, stdout: probes.get(command) };
      }
      calls.push([program, args, options]);
      ticks += 1234;
      return result;
    },
  });
  assert.deepEqual(calls, [
    ['npm', ['run', '--no-if-present', 'verify'], { cwd: resolve('.'), stdio: 'inherit' }],
  ]);
  assert.equal(receipt.elapsedMs, 1234);
  return receipt;
}

test('time-verify measures only the complete source command and records its starting context', () => {
  const receipt = measure({ status: 0, signal: null });
  assert.equal(receipt.outcome, 'passed');
  assert.equal(receipt.status, 0);
  assert.equal(receipt.revision, 'revision');
  assert.equal(receipt.tree, 'tree');
  assert.equal(receipt.dirty, true);
  assert.equal(receipt.cache, 'warm dependencies; cold target');
  assert.equal(receipt.host.platform, process.platform);
  assert.deepEqual(receipt.toolchain, {
    node: process.version,
    npm: '11.19.1',
    cargo: 'cargo fixture',
    rustc: 'rustc fixture',
  });
  assert.equal(receipt.exitCode, 0);
});

test('time-verify preserves the first failed exit without a retry', () => {
  const receipt = measure({ status: 17, signal: null });
  assert.equal(receipt.outcome, 'failed');
  assert.equal(receipt.status, 17);
  assert.equal(receipt.exitCode, 17);
});

test('time-verify never accepts interrupted, missing or errored results as a pass', () => {
  for (const result of [
    { status: null, signal: 'SIGINT' },
    { status: null, signal: null },
    { status: 0, error: new Error('incomplete') },
  ]) {
    const receipt = measure(result);
    assert.equal(receipt.outcome, 'incomplete');
    assert.equal(receipt.signal, result.signal ?? null);
    assert.equal(receipt.status, result.status);
    assert.ok(receipt.exitCode > 0);
  }
});
