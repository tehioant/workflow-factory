import assert from 'node:assert/strict';
import test from 'node:test';
import { agentStop } from '../scripts/agent-stop.mjs';
import { checkGuides } from '../scripts/guides.mjs';

test('offline references resolve in the source document and documented command workspace', () => {
  const files = {
    'AGENTS.md': 'From `desktop/`, run `npm run editor`.',
    'desktop/AGENTS.md': 'From the repository root, run `npm run --no-if-present verify`.',
    'runtime/AGENTS.md': '`node --test ../test/example.mjs`',
    'test/example.mjs': 'throw Error("never import")',
    'desktop/package.json': '{"scripts":{"editor":"exit 1"}}',
    'package.json': '{"scripts":{"verify":"exit 1"}}',
    'README.md': '## Build locally\n```sh\n[ignored](missing)\n```',
    'desktop/docs/checks.md': '[build](../../README.md#build-locally) [external](https://invalid.invalid/)',
  };
  const check = () => checkGuides(Object.keys(files), path => files[path]);
  assert.deepEqual(check(), []);
  delete files['runtime/AGENTS.md'];
  files['desktop/AGENTS.md'] = '`npm run verify`\n`missing/file.ts`\n`node -e "process.exit(41)"`';
  files['desktop/docs/checks.md'] += '\n[moved](old.md)\n[section](../../README.md#ignored)';
  files['README.md'] += '\n~~~\n## Ignored\n~~~';
  const errors = check().join('\n');
  assert.match(errors, /runtime\/AGENTS.md:1:.*missing/);
  assert.match(errors, /desktop\/AGENTS.md:1:.*verify.*desktop\/package.json/);
  assert.match(errors, /desktop\/AGENTS.md:2:.*missing\/file.ts/);
  assert.match(errors, /desktop\/AGENTS.md:3:.*review/);
  assert.match(errors, /checks.md:2:.*old.md/);
  assert.match(errors, /checks.md:3:.*README.md#ignored/);
});

test('agent stop rechecks changed inputs and blocks repeated failures or unavailable tools', () => {
  const checked = [];
  let changed = '';
  let status = 0;
  function run(program, args) {
    if (program === 'git' && args[0] === 'diff' && args.includes('--name-only')) return changed;
    if (program === 'git' && args[0] === 'ls-files') return '';
    checked.push([program, ...args]);
    if (status) throw Error(status);
    return '';
  }
  const stop = active => agentStop({ hook_event_name: 'Stop', stop_hook_active: active }, run, () => true);
  assert.equal(stop(false), 0);
  assert.deepEqual(checked, []);
  changed = 'desktop/docs/checks.md\0';
  status = 'invalid link';
  assert.throws(() => stop(false), /invalid link/);
  assert.throws(() => stop(true), /invalid link/);
  assert.deepEqual(checked, Array(2).fill([process.execPath, 'scripts/guides.mjs']));
  status = 0;
  changed = 'runtime/a b.mjs\0';
  assert.equal(stop(true), 0);
  assert.ok(checked.some(args => args.join(' ') === `${process.execPath} --check -- runtime/a b.mjs`));
  assert.throws(() => agentStop({ hook_event_name: 'Stop' }, () => { throw Error('git unavailable'); }), /git unavailable/);
});
