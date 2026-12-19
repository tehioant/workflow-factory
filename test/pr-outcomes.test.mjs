import assert from 'node:assert/strict';
import test from 'node:test';
import { checkDisclosure, monthlyReport } from '../scripts/pr-outcomes.mjs';

const labels = (...names) => ({ nodes: names.map(name => ({ name })), pageInfo: { hasNextPage: false } });
const assisted = labels('agent-assisted');
const details = '\nAffected scope: parser changes\nHuman verification: checked the error path';
const body = `AI-Assistance: assisted${details}`;

test('PR edits and label changes recheck only visible disclosure and return safe diagnostics', async () => {
  const check = (text, tags = assisted) => checkDisclosure(async (query, variables) => {
    assert.match(query, /^query /);
    assert.equal(variables.number, 12);
    return { pullRequest: { body: text, labels: tags } };
  }, 12);
  assert.equal(await check(body), null);
  assert.equal(await check('AI-Assistance: assisted\nAI drafted parser changes; I verified the error path.'), null);
  assert.match(await check('AI-Assistance: none\nAI scope: drafted parser', labels()), /conflict/);
  assert.match(await check('AI-Assistance: assisted\nAffected scope: [TODO]\nHuman verification: checked tests'), /scope/);
  assert.equal(await check('AI-Assistance: agent-authored' + details), null);
  assert.equal(await check('AI-Assistance: none', labels()), null);
  assert.match(await check('AI-Assistance: none\nAffected scope: AI wrote parser', labels()), /conflict/);
  assert.match(await check(body, labels('ready-for-agent')), /agent-assisted/);
  assert.match(await check('AI-Assistance: none'), /conflict/);
  assert.match(await check(body + '\nAI-Assistance: none'), /conflict/);
  assert.match(await check('AI-Assistance: assisted\nHuman verification: ran tests'), /scope/);
  assert.match(await check('AI-Assistance: assisted\nAffected scope: parser\nHuman verification: TBD'), /verification/);
  for (const hidden of ['<!--\n' + body + '\n-->', '~~~md\n' + body + '\n~~~', '    ' + body,
    'AI-Assistance: <!-- Fill in none, assisted, or agent-authored. -->', '<!--\n```\n-->']) {
    assert.match(await check(hidden), /AI-Assistance/);
  }
});

const page = (nodes, endCursor = null) => ({ nodes, pageInfo: { hasNextPage: !!endCursor, endCursor } });
const user = { __typename: 'User' };
const closedAt = '2026-03-20T00:00:00Z';
const cutoff = '2026-04-01T00:00:00Z';
const pr = number => ({ number, closedAt: number === 2 ? '2026-03-19T00:00:00Z' : closedAt,
  updatedAt: closedAt, author: user, merged: number === 21,
  url: `https://github.com/example/project/pull/${number}` });

test('monthly window counts unique eligible closures and linked post-review changes once', async () => {
  const review = { state: 'CHANGES_REQUESTED', submittedAt: '2026-03-12T00:00:00Z',
    author: user, commit: { oid: 'old' }, url: pr(21).url + '#pullrequestreview-1' };
  const correction = { oid: 'fix', committedDate: '2026-03-14T00:00:00Z', url: pr(21).url + '/commits/fix' };
  const read = async (query, { number, cursor }) => {
    assert.match(query, /^query /);
    if (query.startsWith('query Closures')) {
      assert.match(query, /baseRefName:\s*"main"/);
      assert.match(query, /states:\s*\[CLOSED, MERGED\]/);
      return { pullRequests: cursor ? page([pr(21), pr(20)]) : page([
        { ...pr(23), closedAt: '2026-04-02T00:00:00Z' }, { ...pr(22), author: { __typename: 'Bot' } },
        ...Array.from({ length: 20 }, (_, i) => pr(i + 1)),
      ], 'more') };
    }
    assert.ok(number >= 1 && number <= 21 && number !== 2);
    const ai = number === 21;
    if (query.startsWith('query Evidence')) return { pullRequest: {
      ...pr(number), body: ai ? body : number === 20 ? 'private prompt' : 'AI-Assistance: none',
      labels: ai ? assisted : labels(), reviews: page(ai ? [review, review] : []),
    } };
    assert.match(query, /^query Commits/);
    assert.equal(number, 21);
    return { pullRequest: { commits: cursor ? page([{ commit: correction }, { commit: correction }])
      : page([{ commit: { oid: 'old', committedDate: '2026-03-10T00:00:00Z' } }], 'next') } };
  };
  const result = await monthlyReport(read, cutoff);
  const historical = await monthlyReport(async (query, vars) => {
    const page = await read(query, vars);
    if (vars.number === 21 && query.startsWith('query Evidence')) {
      page.pullRequest.body = 'AI-Assistance: agent-authored. Drafted docs.';
    }
    return page;
  }, cutoff);
  assert.equal(historical.totals['agent-authored'].merged, 1);
  assert.equal(result?.cutoff, cutoff);
  assert.deepEqual(result.rows.map(row => row.number), [...Array.from({ length: 19 }, (_, i) => 21 - i), 1]);
  assert.deepEqual(result.rows[0].rework, { review: review.url, commit: correction.url });
  assert.equal(result.rows[0].url, pr(21).url);
  assert.equal(result.rows[1].outcome, 'unmerged');
  assert.equal(result.rows[1].authorship, 'unknown');
  assert.deepEqual(result.totals.assisted, { closed: 1, merged: 1, rework: 1 });
  assert.equal(result.totals.none.closed, 18);
  assert.equal(result.totals.unknown.closed, 1);
  assert.equal(result.totals['agent-authored'].closed, 0);
  assert.doesNotMatch(JSON.stringify(result), /private prompt|parser changes|rejected/);
});