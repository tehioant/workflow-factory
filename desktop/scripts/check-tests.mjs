import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { nodeCases, rustCases } from './test-inventory.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const desktop = join(root, 'desktop');
if (!existsSync(join(desktop, 'dist/index.html'))) throw new Error('Build bundled frontend assets first: npm --prefix desktop run build');
const checkOnly = process.argv.includes('--inventory-only');
const outputArg = process.argv.indexOf('--output');
const output = outputArg < 0 ? null : resolve(process.argv[outputArg + 1]);
function command(program, args, cwd = root, capture = false, observe) {
  const result = spawnSync(program, args, { cwd, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, stdio: capture ? 'pipe' : 'inherit' });
  observe?.(result);
  if (result.error || result.status !== 0) {
    if (capture) { process.stdout.write(result.stdout ?? ''); process.stderr.write(result.stderr ?? ''); }
    throw result.error ?? new Error(`${program} ${args.join(' ')} exited ${result.status}`);
  }
  return result.stdout ?? '';
}
function files(directory, pattern) {
  return readdirSync(directory, { recursive: true }).filter(path => pattern.test(path)).sort().map(path => join(directory, path));
}
const rootFiles = files(join(root, 'test'), /\.test\.mjs$/);
const frontendFiles = files(join(desktop, 'test'), /\.test\.(?:ts|mjs)$/);
function inventory(paths) {
  return paths.flatMap(path => nodeCases(readFileSync(path, 'utf8'), relative(root, path)));
}
const rootChecks = inventory(rootFiles);
const frontend = inventory(frontendFiles);
// Compile and ask each actual harness for its inventory; no tests/fixtures run here.
const messages = command('cargo', ['test', '--workspace', '--all-targets', '--locked', '--no-run', '--message-format=json'], desktop, true)
  .split('\n').filter(Boolean).map(line => JSON.parse(line));
const artifacts = messages.filter(message => message.reason === 'compiler-artifact' && message.profile.test && message.executable);
const targets = new Map(artifacts.map(message => [message.executable, message]));
const bindings = new Map();
const rust = [...targets.values()].flatMap(message => {
  const target = `${message.target.name}/${message.target.kind.join('+')}`;
  const ids = rustCases(command(message.executable, ['--list'], desktop, true), target);
  bindings.set(message.executable, { target, names: ids.map(id => id.slice(target.length + 4)) });
  return ids;
});

// Only attribute stock Cargo selection. PATH probes alone cannot identify a
// compiler selected by an override, wrapper or hierarchical configuration.
function rustBindings({ stderr, status, error }) {
  if (error || ![0, 101].includes(status)) return null;
  const selectors = /^(?:RUSTC(?:_WORKSPACE)?(?:_WRAPPER)?|CARGO_BUILD_RUSTC.*|CARGO_TARGET_.*_RUNNER)$/;
  if (Object.keys(process.env).some(key => selectors.test(key))) return null;
  const dirs = [resolve(desktop, process.env.CARGO_HOME || join(homedir(), '.cargo'))];
  for (let dir = desktop; ; dir = dirname(dir)) {
    dirs.push(join(dir, '.cargo'));
    if (dirname(dir) === dir) break;
  }
  if (dirs.some(dir => ['config', 'config.toml'].some(file => existsSync(join(dir, file))))) return null;
  const tools = ['rustc', 'cargo'].map(tool => {
    const result = spawnSync(tool, ['--version'], { cwd: desktop, encoding: 'utf8' });
    const version = result.stdout?.match(/^(rustc|cargo) (\d+\.\d+\.\d+) /);
    if (result.status !== 0 || version?.[1] !== tool) throw new Error('Missing tool version');
    return version[0].trim();
  });
  // Cargo announces each executable on stderr in libtest stdout block order.
  const ordered = stderr.split('\n').filter(line => /^\s*Running\b/.test(line)).map(line => {
    const path = line.match(/ \((.+)\)\s*$/)?.[1];
    return path && bindings.get(resolve(desktop, path));
  });
  if (!ordered.length || ordered.includes(undefined) || (status === 0 && ordered.length !== bindings.size)) return null;
  const options = ['RUSTFLAGS', 'CARGO_ENCODED_RUSTFLAGS', 'RUST_TEST_THREADS', 'RUST_TEST_NOCAPTURE', 'CARGO_BUILD_TARGET', 'NODE_OPTIONS'];
  const settings = createHash('sha256').update(JSON.stringify([
    [...rust].sort(), options.map(key => [key, process.env[key]]),
  ])).digest('hex');
  return { toolchain: tools.join(' '), settings, targets: ordered };
}

function logBindings(result) {
  let evidence = null;
  try { evidence = rustBindings(result); } catch { /* Missing evidence never changes the verdict. */ }
  console.log(`Rust bindings: ${JSON.stringify(evidence)}`);
}
const ids = [...rootChecks, ...frontend, ...rust];
if (!rootChecks.length || !frontend.length || !rust.length || new Set(ids).size !== ids.length) throw new Error('Empty suite or duplicate test IDs');
if (ids.length > 200) throw new Error(`Repository has ${ids.length} test cases, exceeding the 200-case cap`);
const receipt = { cwd: root, head: command('git', ['rev-parse', 'HEAD'], root, true).trim(), counts: { rootChecks: rootChecks.length, frontend: frontend.length, rust: rust.length, total: ids.length }, ids, executed: false };
console.log(`Combined inventory: rootChecks ${rootChecks.length} + frontend ${frontend.length} + Rust ${rust.length} = ${ids.length}/200`);
if (!checkOnly) {
  function runNode(paths, expected, extra = []) {
    const text = command(process.execPath, [...extra, '--test', '--test-reporter=tap', ...paths], root, true);
    process.stdout.write(text);
    const actual = Number(text.match(/^# tests (\d+)$/m)?.[1]);
    if (actual !== expected || !/^# skipped 0$/m.test(text) || !/^# todo 0$/m.test(text)) throw new Error('Executed Node cases differ from inventory or include incomplete cases');
    return actual;
  }
  const actualRoot = runNode(rootFiles, rootChecks.length);
  const actualFrontend = runNode(frontendFiles, frontend.length, ['--experimental-strip-types']);
  const text = command('cargo', ['test', '--workspace', '--all-targets', '--locked'], desktop, true, logBindings);
  process.stdout.write(text);
  const summaries = [...text.matchAll(/test result: ok\. (\d+) passed; (\d+) failed; (\d+) ignored;/g)];
  const actualRust = summaries.reduce((sum, match) => sum + Number(match[1]), 0);
  if (actualRust !== rust.length || summaries.some(match => Number(match[2]) || Number(match[3]))) throw new Error('Executed Rust cases differ from inventory or include incomplete cases');
  receipt.executed = { rootChecks: actualRoot, frontend: actualFrontend, rust: actualRust, total: actualRoot + actualFrontend + actualRust };
}
if (output) writeFileSync(output, JSON.stringify(receipt, null, 2) + '\n');
