import assert from 'node:assert/strict';
import test from 'node:test';
import { repair, propose } from '../scripts/doc-repair.mjs';

test('only unique documentation moves can produce one review request', async () => {
  const old = 'docs/old.md';
  const before = new Map([[old, 'old']]);
  const after = new Map([['docs/new.md', 'old'], ['docs/index.md', 'index']]);
  const text = '[move](old.md#anchor)\n```md\n[example](old.md)\n```';
  const change = repair(before, after, () => text);
  assert.deepEqual(change, { path: 'docs/index.md', content: text.replace('old.md', 'new.md') });
  assert.equal(repair(before, new Map([...after, ['docs/copy.md', 'old']]), () => text), null);
  assert.equal(repair(before, after, () => 'unchanged'), null);
  const calls = [];
  const create = async () => { calls.push('proposal'); return 'review'; };
  assert.equal(await propose(change, async () => false, create), 'review');
  await propose(change, async () => true, create);
  await propose(null, async () => false, create);
  assert.deepEqual(calls, ['proposal']);
});
