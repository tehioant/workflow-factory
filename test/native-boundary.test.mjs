import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import test from 'node:test';
import { ESLint } from 'eslint';

test('staged lint refuses a divergent native boundary before loading ESLint', (t) => {
  const cwd = mkdtempSync(resolve(tmpdir(), 'staged-rule-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const env = { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', HOME: cwd };
  const git = (...args) => execFileSync('git', args, { cwd, env });
  git('init', '-q');
  mkdirSync(resolve(cwd, 'scripts'));
  mkdirSync(resolve(cwd, 'desktop/src'), { recursive: true });
  const rule = 'scripts/native-boundary.mjs';
  for (const file of [
    '.prettierrc.json',
    '.prettierignore',
    'eslint.config.js',
    rule,
    'package.json',
    'desktop/package.json',
    'desktop/svelte.config.js',
    'desktop/src/App.svelte',
  ]) {
    writeFileSync(resolve(cwd, file), '{}');
  }
  git('add', '.');
  writeFileSync(resolve(cwd, rule), '// unstaged');
  const result = spawnSync(process.execPath, [resolve('scripts/check-staged.mjs')], {
    cwd,
    env,
    encoding: 'utf8',
  });
  assert.equal(result.status, 1);
  assert.ok(result.stderr.includes(`Unstaged check policy: ${rule}`), result.stderr);
});

const eslint = new ESLint();
const core = "import { invoke } from '@tauri-apps/api/core';";
const adapter = "import { createCommands } from './lib/commands.ts';";

async function lint(view, script) {
  const filePath = resolve('desktop/src', view);
  const [result] = await eslint.lintText(`<script lang="ts">\n${script}\n</script>`, { filePath });
  assert.equal(result.filePath, filePath);
  return result.messages.map(({ ruleId, severity, line, column }) => [
    ruleId,
    severity,
    line,
    column,
  ]);
}

test('native boundary accepts both adapter injections and unrelated invoke callbacks', async () => {
  assert.deepEqual(await lint('App.svelte', `${core}\n${adapter}\ncreateCommands(invoke);`), []);
  const signin = "import { signInCommands } from './signin.ts';";
  assert.deepEqual(
    await lint('lib/SignIn.svelte', `${core}\n${signin}\nsignInCommands(invoke);`),
    [],
  );
  assert.deepEqual(
    await lint('lib/Panel.svelte', 'export function run(invoke: () => void) { invoke(); }'),
    [],
  );
});

test('native boundary locates direct, renamed and copied invoke uses in views', async () => {
  const renamed = "import { invoke as send } from '@tauri-apps/api/core';";
  for (const [view, script, column] of [
    ['App.svelte', `${core}\ninvoke<void>('shutdown_finish');`, 1],
    ['lib/Panel.svelte', `${renamed}\nsend('queue_status');`, 1],
    ['lib/SignIn.svelte', `${core}\nconst send = invoke; send('queue_status');`, 14],
    [
      'lib/Panel.svelte',
      "import * as api from '@tauri-apps/api/core';\napi.invoke('queue_status');",
      1,
    ],
    [
      'lib/Panel.svelte',
      "import { core } from '@tauri-apps/api/index';\ncore.invoke('queue_status');",
      1,
    ],
    [
      'lib/Panel.svelte',
      "import { core } from '@tauri-apps/api';\ncore.invoke('queue_status');",
      1,
    ],
    [
      'lib/Panel.svelte',
      "async function load() {\nimport('@tauri-apps/api/core').then(api => api.invoke('queue_status')); } load();",
      1,
    ],
  ]) {
    assert.deepEqual(await lint(view, script), [['local/native-boundary', 2, 3, column]], script);
  }
});

test('native boundary checks the view and actual adapter binding, not just its name', async () => {
  for (const [view, binding] of [
    ['Other.svelte', adapter],
    ['App.svelte', "import { createCommands } from './other.ts';"],
    ['App.svelte', 'function createCommands(send: () => void) { send(); }'],
  ]) {
    const script = `${core}\n${binding}\ncreateCommands(invoke);`;
    assert.deepEqual(await lint(view, script), [['local/native-boundary', 2, 4, 16]], script);
  }
});
