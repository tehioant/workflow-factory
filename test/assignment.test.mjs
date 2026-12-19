import assert from 'node:assert/strict';
import test from 'node:test';
import { assign } from '../scripts/assignment.mjs';

test('only the authorized fresh issue can claim a bounded assignment', async () => {
  const request = { operator: '47829208', issue: '17', updated: '2026-10-12T10:00:00Z', minutes: '5' };
  const ticket = { number: 17, state: 'open', updated_at: request.updated, labels: [{ name: 'ready-for-agent' }] };
  const read = async () => ticket;
  const never = () => assert.fail('unexpected assignment');
  for (const patch of [{ operator: '1' }, { minutes: '0' }, { minutes: '9999' }, { issue: '018' }, { updated: 'old' }]) {
    await assert.rejects(assign({ ...request, ...patch }, read, never), /refused/);
  }
  for (const patch of [{ state: 'closed' }, { labels: [] }, { pull_request: {} }]) {
    await assert.rejects(assign(request, async () => ({ ...ticket, ...patch }), never), /refused/);
  }
  const key = '1439290566-17-20261012100000';
  assert.equal(await assign(request, read, async payload => {
    assert.deepEqual(payload, { key, issue: 17, updated: request.updated, minutes: 5, mode: 'local-only' });
    return { key, state: 'accepted' };
  }), `accepted: ${key}`);
  for (const state of ['duplicate', 'unknown']) {
    let calls = 0;
    await assert.rejects(assign(request, read, async () => { calls++; return { key, state }; }), /reconcile/);
    assert.equal(calls, 1);
  }
});
