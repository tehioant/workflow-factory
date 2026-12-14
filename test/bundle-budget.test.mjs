import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkBundle } from '../scripts/bundle-budget.mjs';

function output(t) {
  const dir = mkdtempSync(join(tmpdir(), 'frontend-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'index.html'), '<html>');
  return dir;
}

test('frontend budget counts split JS and CSS bytes, not fonts or source maps', (t) => {
  const dir = output(t);
  writeFileSync(join(dir, 'assets/app.js'), Buffer.alloc(369_996));
  writeFileSync(join(dir, 'assets/app.css'), 'é');
  writeFileSync(join(dir, 'assets/font.ttf'), 'font');
  writeFileSync(join(dir, 'assets/app.js.map'), 'map');
  writeFileSync(join(dir, 'chunk.mjs'), 'ab');
  assert.match(checkBundle(dir), /370000 bytes.*limit 370000.*delta \+399/);
  writeFileSync(join(dir, 'chunk.mjs'), 'abc');
  assert.throws(() => checkBundle(dir), /370001 bytes.*limit 370000.*delta \+400/);
});

test('frontend budget refuses absent and empty build outputs', (t) => {
  const dir = output(t);
  assert.throws(() => checkBundle(join(dir, 'missing')), /ENOENT/);
  writeFileSync(join(dir, 'app.css'), 'body{}');
  assert.throws(() => checkBundle(dir), /missing.*JavaScript/i);
  writeFileSync(join(dir, 'app.js'), 'main()');
  writeFileSync(join(dir, 'app.css'), '');
  assert.throws(() => checkBundle(dir), /empty.*app.css/i);
  rmSync(join(dir, 'app.css'));
  assert.throws(() => checkBundle(dir), /missing.*CSS/i);
});
