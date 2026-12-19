import assert from 'node:assert/strict';
import test from 'node:test';
import { compare } from '../scripts/readiness.mjs';

test('only matching readiness definitions establish a regression', () => {
  const base = { definitions: { gate: 'ci', docs: 'guides' }, signals: { gate: true, docs: false } };
  const current = { ...base, signals: { gate: false, docs: true } };
  assert.deepEqual(compare(current, base), { baseline: 'matched', lost: ['gate'] });
  assert.equal(compare(current).baseline, 'missing');
  assert.equal(compare(current, { ...base, definitions: { gate: 'other' } }).baseline, 'incompatible');
  assert.throws(() => compare(current, { ...base, signals: {} }), /incomplete/);
});
