import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(import.meta.url);
const root = resolve(dirname(script), '../..');
const desktop = join(root, 'desktop');
const stages = [
  ['npm', ['run', 'check']],
  ['npm', ['run', 'build']],
  ['cargo', ['fmt', '--all', '--check'], desktop],
  ['cargo', ['clippy', '--workspace', '--all-targets', '--locked', '--', '-D', 'warnings'], desktop],
  ['cargo', ['run', '-p', 'workflow-engine', '--locked', '--bin', 'export-types', '--', '--check'], desktop],
  ['npm', ['test']],
];

function failure(result) {
  return result.error?.message ?? result.signal ?? `exit ${result.status}`;
}

export function verifySource({ toolchainOnly = false, nodeVersion = process.versions.node, run = spawnSync } = {}) {
  const expectedNode = readFileSync(join(root, '.node-version'), 'utf8').trim();
  const { packageManager } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const expectedNpm = /^npm@(\d+\.\d+\.\d+)$/.exec(packageManager)?.[1];
  if (!/^\d+\.\d+\.\d+$/.test(expectedNode) || !expectedNpm) {
    console.error('Declare exact versions in .node-version and the root package.json packageManager (npm@X.Y.Z).');
    return 1;
  }
  if (nodeVersion !== expectedNode) {
    console.error(`Found Node ${nodeVersion}; put Node ${expectedNode} from .node-version on PATH and retry.`);
    return 1;
  }
  const probe = run('npm', ['--version'], { cwd: root, encoding: 'utf8' });
  if (probe.error || probe.status !== 0) {
    console.error(`Cannot run npm --version (${failure(probe)}). Put npm ${expectedNpm} from package.json on PATH and retry.`);
    return probe.status || 1;
  }
  const npmVersion = probe.stdout.trim();
  if (npmVersion !== expectedNpm) {
    console.error(`Found npm ${npmVersion || '(no version)'}; put npm ${expectedNpm} from package.json on PATH and retry.`);
    return 1;
  }
  console.log(`Source toolchain: Node ${nodeVersion}; npm ${npmVersion}`);
  if (toolchainOnly) return 0;

  for (const [program, args, cwd = root] of stages) {
    const command = [program, ...args].join(' ');
    console.log(`\n> ${command}`);
    const result = run(program, args, { cwd, stdio: 'inherit' });
    if (result.error || result.status !== 0) {
      console.error(`Required source check failed: ${command} (${failure(result)})`);
      return result.status || 1;
    }
  }
  return 0;
}

// Node versions without import.meta.main must still reach the mismatch check.
const isMain = import.meta.main ?? (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === script);
if (isMain) {
  const args = process.argv.slice(2);
  if (args.length === 0 || (args.length === 1 && args[0] === '--toolchain-only')) {
    process.exitCode = verifySource({ toolchainOnly: args.length === 1 });
  } else {
    console.error('Usage: npm run verify (or node desktop/scripts/verify-source.mjs --toolchain-only)');
    process.exitCode = 1;
  }
}