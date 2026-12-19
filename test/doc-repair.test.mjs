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
  for (const example of ['<!-- [example](old.md) -->', '<!--\n[example](old.md)\n-->',
    '- Example\n    ```md\n  [example](old.md)\n    ```',
    '1. ~~~md\n   [example](old.md)\n   ~~~',
    '\\[example](old.md)', '```md\n```example\n[link](old.md)\n```']) {
    assert.equal(repair(before, after, () => example), null);
  }
  const writes = [];
  const api = async (route, payload) => {
    if (route.startsWith('pulls?state=all&head=tehioant:maintenance/link-')) return [];
    if (route === 'git/ref/heads/main') return { object: { sha: 'base' } };
    writes.push(route);
    if (route === 'git/trees') {
      assert.deepEqual(payload.tree, [{ ...change, type: 'blob', mode: '100644' }]);
      return { sha: 'updated-tree' };
    }
    if (route === 'git/commits') return { sha: 'candidate' };
    if (route === 'git/refs') return {};
    assert.equal(route, 'pulls');
    assert.match(payload.body, /## Verification[\s\S]*candidate/);
    assert.match(payload.body, /AI-Assistance: none/);
    assert.match(payload.body, /Review evidence:.*base.*candidate/);
    return { html_url: 'review' };
  };
  assert.equal(await propose(change, 'base', 'tree', api), 'review');
  assert.deepEqual(writes, ['git/trees', 'git/commits', 'git/refs', 'pulls']);
  const existing = async route => {
    assert.match(route, /^pulls\?state=all&head=/);
    return [{ number: 12 }];
  };
  assert.equal(await propose(change, 'base', 'tree', existing), 'Already proposed');
  assert.equal(await propose(null, 'base', 'tree', assert.fail), 'No eligible repair');
});
