import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { nodeCases } from './test-inventory.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const desktop = join(root, 'desktop');
const [lane, destination, ...extra] = process.argv.slice(2);
assert.ok(
  ['frontend', 'rust'].includes(lane) && destination && !extra.length,
  'Usage: node desktop/scripts/check-focused-coverage.mjs frontend|rust NEW_OUTPUT_DIR',
);
assert.equal(process.versions.node, readFileSync(join(root, '.node-version'), 'utf8').trim());
const output = resolve(destination);
mkdirSync(output); // A fresh directory prevents reuse of stale coverage evidence.
const artifact = (name) => join(output, name);
const env = { ...process.env };
for (const name of Object.keys(env)) {
  if (name === 'NODE_OPTIONS' || name === 'NODE_V8_COVERAGE' || name.startsWith('NODE_TEST_'))
    delete env[name];
}
delete env.OPENAI_API_KEY;
delete env.ANTHROPIC_API_KEY;

function run(label, program, args, { cwd = root, childEnv = env } = {}) {
  const result = spawnSync(program, args, {
    cwd,
    env: childEnv,
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
  });
  writeFileSync(artifact(`${label}.stdout`), result.stdout ?? '');
  writeFileSync(artifact(`${label}.stderr`), result.stderr ?? '');
  appendFileSync(
    artifact('commands.jsonl'),
    JSON.stringify({
      label,
      cwd,
      program,
      args,
      status: result.status,
      signal: result.signal,
      error: result.error?.message,
    }) + '\n',
  );
  if (result.status !== 0) {
    process.stderr.write(result.stderr ?? '');
    throw result.error ?? new Error(`${label} exited ${result.status}; see ${output}`);
  }
  return result.stdout;
}

function coverage(lcov, source, kind) {
  assert.deepEqual(
    [...lcov.matchAll(/^SF:(.+)$/gm)].map((match) => resolve(root, match[1])),
    [join(root, source)],
  );
  const counts =
    kind === 'lines'
      ? [...lcov.matchAll(/^DA:\d+,(\d+)(?:,.*)?$/gm)]
      : [...lcov.matchAll(/^BRDA:\d+,[^,]+,[^,]+,(\d+|-)$/gm)];
  const found = counts.length;
  const hit = counts.filter((match) => Number(match[1]) > 0).length;
  const prefix = kind === 'lines' ? 'L' : 'BR';
  assert.match(lcov, new RegExp(`^${prefix}F:${found}$`, 'm'));
  assert.match(lcov, new RegExp(`^${prefix}H:${hit}$`, 'm'));
  assert.ok(hit > 0, `No ${kind} hit in ${source}`);
  return { hit, found };
}

function frontend() {
  const tests = [
    'desktop/test/editor.test.ts',
    'desktop/test/graph.test.ts',
    'desktop/test/model-providers.test.ts',
  ];
  const source = 'desktop/src/lib/editor.ts';
  const expected = tests
    .flatMap((file) =>
      nodeCases(readFileSync(join(root, file), 'utf8'), file).map((id) =>
        id.slice(file.length + 4),
      ),
    )
    .sort();
  try {
    run('node', process.execPath, [
      '--test',
      '--experimental-test-coverage',
      `--test-coverage-include=${source}`,
      '--test-coverage-lines=87',
      '--test-coverage-branches=65',
      '--test-reporter=tap',
      `--test-reporter-destination=${artifact('frontend.tap')}`,
      '--test-reporter=lcov',
      `--test-reporter-destination=${artifact('frontend.lcov')}`,
      ...tests,
    ]);
  } catch (error) {
    // TAP contains the native runner's threshold diagnostic as well as assertion failures.
    try {
      process.stderr.write(readFileSync(artifact('frontend.tap'), 'utf8'));
    } catch {
      /* No TAP produced. */
    }
    throw error;
  }
  const tap = readFileSync(artifact('frontend.tap'), 'utf8');
  assert.deepEqual([...tap.matchAll(/^ok \d+ - (.+)$/gm)].map((row) => row[1]).sort(), expected);
  assert.match(tap, new RegExp(`^# pass ${expected.length}$`, 'm'));
  for (const key of ['fail', 'cancelled', 'skipped', 'todo'])
    assert.match(tap, new RegExp(`^# ${key} 0$`, 'm'));
  const lcov = readFileSync(artifact('frontend.lcov'), 'utf8');
  return {
    source,
    tests: expected.length,
    lines: coverage(lcov, source, 'lines'),
    branches: coverage(lcov, source, 'branches'),
  };
}

function rust() {
  const source = 'desktop/engine/src/providers.rs';
  const tests = [
    'decodes_anthropic_sdk_nonstreaming_follow_up_fixture',
    'decodes_openai_sdk_completed_response_snapshot',
    'descriptors_expose_only_two_bundled_nonsecret_bindings',
    'extracts_only_completed_terminal_text_in_order',
    'prepares_fixed_nonsecret_text_only_requests',
    'refuses_nonterminal_nontext_malformed_and_oversized_responses',
  ];
  const version = /^channel = "(\d+\.\d+\.\d+)"$/m.exec(
    readFileSync(join(desktop, 'rust-toolchain.toml'), 'utf8'),
  )?.[1];
  assert.ok(version, 'Expected a pinned Rust version');
  const pin = `+${version}`;
  const options = { cwd: desktop };
  const info = run('rustc-version', 'rustc', [pin, '-vV'], options);
  const host = /^host: (\S+)$/m.exec(info)?.[1];
  const llvmVersion = /^LLVM version: (\d+\.\d+\.\d+)$/m.exec(info)?.[1];
  assert.ok(host && llvmVersion, 'Cannot identify the pinned Rust host/LLVM version');
  const sysroot = run('rustc-sysroot', 'rustc', [pin, '--print', 'sysroot'], options).trim();
  const tools = env.LLVM_TOOLS_BIN ?? join(sysroot, 'lib/rustlib', host, 'bin');
  const llvm = (name, args) => run(name, join(tools, name), args, options);
  for (const name of ['llvm-profdata', 'llvm-cov']) {
    const text = run(`${name}-version`, join(tools, name), ['--version'], options);
    assert.equal(
      /^\s*LLVM version (\d+\.\d+\.\d+)/m.exec(text)?.[1],
      llvmVersion,
      'Use LLVM tools from the pinned Rust toolchain',
    );
  }
  const buildEnv = {
    ...env,
    CARGO_ENCODED_RUSTFLAGS: '-Cinstrument-coverage',
    CARGO_INCREMENTAL: '0',
    CARGO_PROFILE_TEST_DEBUG: '0',
    LLVM_PROFILE_FILE: artifact('build-%m-%p.profraw'),
  };
  const build = run(
    'cargo-build',
    'cargo',
    [
      pin,
      'test',
      '--offline',
      '--locked',
      '-p',
      'workflow-engine',
      '--test',
      'providers',
      '--target',
      host,
      '--target-dir',
      join(desktop, 'target/focused-coverage'),
      '--no-run',
      '--message-format=json',
    ],
    { ...options, childEnv: buildEnv },
  );
  const binaries = build
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
    .filter(
      (entry) =>
        entry.reason === 'compiler-artifact' &&
        entry.target.name === 'providers' &&
        entry.executable,
    );
  assert.equal(binaries.length, 1);
  const binary = binaries[0].executable;
  const raw = artifact('rust.profraw');
  const profdata = artifact('rust.profdata');
  const result = run('provider-tests', binary, ['--exact', ...tests], {
    ...options,
    childEnv: { ...env, LLVM_PROFILE_FILE: raw },
  });
  assert.deepEqual(
    [...result.matchAll(/^test (\S+) \.\.\. ok$/gm)].map((row) => row[1]).sort(),
    tests,
  );
  assert.match(
    result,
    new RegExp(`^test result: ok\\. ${tests.length} passed; 0 failed; 0 ignored; 0 measured;`, 'm'),
  );
  llvm('llvm-profdata', ['merge', '-sparse', raw, '-o', profdata]);
  const { data } = JSON.parse(
    llvm('llvm-cov', [
      'export',
      '--summary-only',
      binary,
      `--instr-profile=${profdata}`,
      join(root, source),
    ]),
  );
  const reports = data.flatMap(({ files }) => files);
  assert.deepEqual(
    reports.map(({ filename }) => filename),
    [join(root, source)],
  );
  const { count: found, covered: hit } = reports[0].summary.lines;
  assert.ok(
    Number.isInteger(hit) && Number.isInteger(found) && hit > 0 && hit <= found,
    `No valid line counts in ${source}`,
  );
  const lines = { hit, found };
  assert.ok(
    lines.hit * 100 >= 90 * lines.found,
    `Rust line coverage below 90%: ${lines.hit}/${lines.found} in ${source}; see ${output}`,
  );
  return { source, tests: tests.length, lines };
}

const head = run('git-head', 'git', ['rev-parse', 'HEAD']).trim();
const result = { head, lane, ...(lane === 'frontend' ? frontend() : rust()) };
writeFileSync(artifact('summary.json'), JSON.stringify(result, null, 2) + '\n');
console.log(result);
