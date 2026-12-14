import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifySource } from '../desktop/scripts/verify-source.mjs';

const script = fileURLToPath(import.meta.url);
const root = dirname(dirname(script));
const desktop = join(root, 'desktop');
const ci = ['ci', '--ignore-scripts', '--no-audit', '--no-fund', '--include=dev'];

export function setup({
  run = spawnSync,
  platform = process.platform,
  npmExecPath = process.env.npm_execpath,
} = {}) {
  const status = verifySource({ toolchainOnly: true, run, npmExecPath });
  if (status) return status;

  function check(program, args, options = {}) {
    const result = run(program, args, {
      cwd: desktop,
      env: { ...process.env, RUSTUP_AUTO_INSTALL: '0' },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
      ...options,
    });
    if (result.error || result.status !== 0) {
      throw new Error(
        `${program} ${args.join(' ')} failed (${result.error?.code ?? result.signal ?? result.status})`,
      );
    }
    return result.stdout;
  }

  try {
    const pin = readFileSync(join(desktop, 'rust-toolchain.toml'), 'utf8').match(
      /^channel\s*=\s*"(\d+\.\d+\.\d+)"/m,
    )?.[1];
    const rust = check('rustc', ['-vV']);
    const host = rust.match(/^host: (\S+)$/m)?.[1];
    if (
      !pin ||
      !host ||
      !rust.startsWith(`rustc ${pin} `) ||
      !check('cargo', ['--version']).startsWith(`cargo ${pin} `)
    ) {
      throw new Error('Select rustc and cargo from desktop/rust-toolchain.toml');
    }
    check('cargo', ['fmt', '--version']);
    check('cargo', ['clippy', '--version']);
    check('python3', ['-I', '-c', 'import sys; sys.exit(sys.version_info < (3, 10))']);
    if (platform === 'linux') {
      check('cc', ['-E', '-include', 'xdo.h', '-x', 'c', '/dev/null']);
      check('c++', ['--version']);
      check('pkg-config', [
        '--print-errors',
        '--exists',
        'gtk+-3.0',
        'webkit2gtk-4.1',
        'ayatana-appindicator3-0.1',
        'librsvg-2.0',
        'openssl',
      ]);
    } else if (platform === 'darwin') {
      check('xcrun', ['--sdk', 'macosx', '--show-sdk-version']);
      check('xcrun', ['--find', 'clang++']);
    } else {
      throw new Error('Use a Linux or macOS development host');
    }

    check('cargo', ['fetch', '--locked', '--target', host], { stdio: 'inherit' });
    for (const cwd of [root, desktop]) {
      console.log(`Installing locked dependencies in ${cwd}`);
      if (npmExecPath) check(process.execPath, [npmExecPath, ...ci], { cwd, stdio: 'inherit' });
      else check('npm', ci, { cwd, stdio: 'inherit' });
    }
    return 0;
  } catch (error) {
    console.error(
      `Setup: ${error.message}. See desktop/docs/checks.md for prerequisites and recovery.`,
    );
    return 1;
  }
}

// Older Node versions must reach the version refusal, not exit successfully.
const main =
  import.meta.main ??
  (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === script);
if (main) process.exitCode = setup();
