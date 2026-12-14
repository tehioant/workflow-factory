import { spawnSync } from 'node:child_process';
import { closeSync, openSync, writeFileSync } from 'node:fs';
import { arch, availableParallelism, cpus, platform, release, totalmem } from 'node:os';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const desktop = resolve(root, 'desktop');
const args = ['run', '--no-if-present', 'verify'];

export function timeVerify(cache, { run = spawnSync, now = () => performance.now() } = {}) {
  function probe(program, argv, cwd = root) {
    const result = run(program, argv, {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, RUSTUP_AUTO_INSTALL: '0' },
    });
    if (result.error || result.signal || result.status !== 0) {
      throw new Error(`Cannot record ${program} ${argv.join(' ')}`);
    }
    return result.stdout.trim();
  }

  const [revision, tree] = probe('git', ['rev-parse', 'HEAD', 'HEAD^{tree}']).split('\n');
  const context = {
    command: ['npm', ...args].join(' '),
    revision,
    tree,
    dirty: Boolean(probe('git', ['status', '--porcelain', '--untracked-files=normal'])),
    toolchain: {
      node: process.version,
      npm: probe('npm', ['--version']),
      cargo: probe('cargo', ['--version'], desktop),
      rustc: probe('rustc', ['--version'], desktop),
    },
    host: {
      platform: platform(),
      release: release(),
      arch: arch(),
      cpu: cpus()[0]?.model,
      parallelism: availableParallelism(),
      memoryBytes: totalmem(),
    },
    cache,
    startedAt: new Date().toISOString(),
  };
  const start = now();
  const result = run('npm', args, { cwd: root, stdio: 'inherit' });
  const elapsedMs = now() - start;
  const { status, signal, error } = result;
  const complete = Number.isInteger(status) && !signal && !error;
  let outcome = 'incomplete';
  if (complete) outcome = status === 0 ? 'passed' : 'failed';
  return {
    ...context,
    elapsedMs,
    status: status ?? null,
    signal: signal ?? null,
    error: error?.message ?? null,
    outcome,
    exitCode: complete ? status : status || 1,
  };
}

if (import.meta.main) {
  const [file, cache, ...extra] = process.argv.slice(2);
  if (!file || !cache?.trim() || extra.length) {
    throw new Error('Usage: node scripts/time-verify.mjs NEW_RECEIPT.json "initial cache state"');
  }
  const fd = openSync(file, 'wx', 0o600);
  try {
    const receipt = timeVerify(cache);
    process.exitCode = receipt.exitCode;
    writeFileSync(fd, `${JSON.stringify(receipt, null, 2)}\n`);
  } finally {
    closeSync(fd);
  }
}
