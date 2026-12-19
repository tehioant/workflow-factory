const disclosureFields = `body labels(first: 100) { nodes { name } pageInfo { hasNextPage } }`;
const repository = 'repository(owner: $owner, name: $name)';

// Plain lines only. Ignore template comments, fenced examples and indented code.
function visibleLines(body) {
  const lines = [];
  let fence;
  for (const line of body.replace(/<!--[\s\S]*?(?:-->|$)/g, '').split(/\r?\n/)) {
    if (fence) {
      if (fence.test(line)) fence = null;
      continue;
    }
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (marker) fence = new RegExp(`^ {0,3}${marker[0]}{${marker.length},}\\s*$`);
    else if (!/^(?: {4}| *\t)/.test(line)) lines.push(line.trim());
  }
  return lines;
}

function disclosure({ body, labels }) {
  if (labels.pageInfo.hasNextPage) throw new Error('Incomplete labels');
  const tagged = labels.nodes.some(({ name }) => name.toLowerCase() === 'agent-assisted');
  const lines = visibleLines(body);
  const declarations = lines.filter(line => /^AI-Assistance\s*:/i.test(line));
  if (declarations.length > 1) return { error: 'Remove conflicting or duplicate AI-Assistance lines.' };
  const kind = /^AI-Assistance:\s*(none|assisted|agent-authored)$/.exec(declarations[0])?.[1];
  if (!kind) return { error: 'Set one visible AI-Assistance: none, assisted or agent-authored.' };
  const statements = lines.flatMap(line => line.split(/;\s+/));
  const filled = pattern => statements.some(line => {
    const value = pattern.exec(line)?.[1].match(/[\p{L}\p{N}](?:.*[\p{L}\p{N}])?/u)?.[0];
    return value && !/^(?:tbd|todo|n\/?a|none|pending|fill in.*)$/i.test(value);
  });
  const aiScope = filled(/^(?:AI scope:|AI (?:drafted|wrote|revised|implemented) )(.+)$/i);
  if (kind === 'none') {
    return tagged || aiScope ? { error: 'AI scope or agent-assisted conflicts with none.' } : { kind };
  }
  if (!tagged) return { error: 'Apply the agent-assisted label.' };
  if (!aiScope && !filled(/^(?:Affected scope|Scope):(.+)$/i)) {
    return { error: 'Describe Affected scope: on a separate line.' };
  }
  if (!filled(/^(?:Human verification:|(?:Human|I) (?:verified|checked|tested|ran) )(.+)$/i)) {
    return { error: 'Describe Human verification: on a separate line.' };
  }
  return { kind };
}

export async function checkDisclosure(read, number) {
  const { pullRequest } = await read(`query Disclosure($owner:String!, $name:String!, $number:Int!) {
    ${repository} { pullRequest(number:$number) { ${disclosureFields} } }
  }`, { number });
  return disclosure(pullRequest).error ?? null;
}

const pagination = 'pageInfo { hasNextPage endCursor }';
const closures = `query Closures($owner:String!, $name:String!, $cursor:String) {
  ${repository} {
    pullRequests(baseRefName: "main", states: [CLOSED, MERGED], first:100, after:$cursor,
      orderBy:{field:UPDATED_AT, direction:DESC}) {
      ${pagination} nodes { number author { __typename } closedAt updatedAt merged url }
    }
  }
}`;
const evidence = `query Evidence($owner:String!, $name:String!, $number:Int!, $cursor:String) {
  ${repository} { pullRequest(number:$number) {
    closedAt ${disclosureFields}
    reviews(first:100, after:$cursor) {
      ${pagination} nodes { author { __typename } state submittedAt url commit { oid } }
    }
  } }
}`;
const commits = `query Commits($owner:String!, $name:String!, $number:Int!, $cursor:String) {
  ${repository} { pullRequest(number:$number) {
    commits(first:100, after:$cursor) {
      ${pagination} nodes { commit { oid committedDate url } }
    }
  } }
}`;

function next({ pageInfo }) {
  if (!pageInfo.hasNextPage) return null;
  if (!pageInfo.endCursor) throw new Error('Missing cursor');
  return pageInfo.endCursor;
}

async function latestClosures(read, cutoff) {
  const selected = new Map();
  let cursor = null;
  do {
    const { pullRequests } = await read(closures, { cursor });
    for (const pr of pullRequests.nodes) {
      if (pr.author?.__typename === 'User' && Date.parse(pr.closedAt) <= Date.parse(cutoff)) {
        selected.set(pr.number, pr);
      }
    }
    const latest = [...selected.values()].sort((a, b) =>
      Date.parse(b.closedAt) - Date.parse(a.closedAt) || b.number - a.number);
    // Updates cannot precede closure. Keep paging across ties at the window boundary.
    cursor = next(pullRequests);
    if (!cursor || (latest.length >= 20 &&
      Date.parse(pullRequests.nodes.at(-1).updatedAt) < Date.parse(latest[19].closedAt))) {
      return latest.slice(0, 20);
    }
  } while (cursor);
}

async function reworkEvidence(read, { number, closedAt }, reviews) {
  if (!reviews.length) return null;
  let cursor = null;
  const seen = new Set();
  do {
    const { pullRequest } = await read(commits, { number, cursor });
    for (const { commit } of pullRequest.commits.nodes) {
      if (seen.has(commit.oid)) continue;
      const time = Date.parse(commit.committedDate);
      const request = reviews.find(review => seen.has(review.commit.oid) &&
        Date.parse(review.submittedAt) < time && time <= Date.parse(closedAt));
      if (request) return { review: request.url, commit: commit.url };
      seen.add(commit.oid);
    }
    cursor = next(pullRequest.commits);
  } while (cursor);
  return null;
}

// Historical PRs predate the separate scope/verification fields. Attribution is
// not proof that the PR would pass today's stricter disclosure check.
function attribution(pr) {
  const lines = visibleLines(pr.body).filter(line => /^AI-Assistance\s*:/i.test(line));
  if (lines.length === 1 && !pr.labels.pageInfo.hasNextPage &&
      pr.labels.nodes.some(label => label.name.toLowerCase() === 'agent-assisted')) {
    const kind = /^AI-Assistance:\s*(assisted|agent-authored)(?:[.\s]|$)/.exec(lines[0])?.[1];
    if (kind && !/\b(?:none|assisted|agent-authored)\b/i.test(lines[0].split(kind).slice(1).join(kind))) return kind;
  }
  return disclosure(pr).kind ?? 'unknown';
}

async function outcome(read, pr) {
  const { number, url, closedAt, merged } = pr;
  const requests = [];
  let cursor = null;
  let authorship;
  do {
    const { pullRequest } = await read(evidence, { number, cursor });
    if (pullRequest.closedAt !== closedAt) throw new Error('Closure changed');
    authorship = attribution(pullRequest);
    requests.push(...pullRequest.reviews.nodes.filter(review => review.author?.__typename === 'User' &&
      review.state === 'CHANGES_REQUESTED' && review.commit && review.submittedAt));
    cursor = next(pullRequest.reviews);
  } while (cursor);
  return { number, url, closedAt, authorship, outcome: merged ? 'merged' : 'unmerged',
    rework: await reworkEvidence(read, pr, requests) };
}

export async function monthlyReport(read, cutoff) {
  const rows = [];
  const totals = Object.fromEntries(['assisted', 'agent-authored', 'none', 'unknown'].map(kind =>
    [kind, { closed: 0, merged: 0, rework: 0 }]));
  for (const pr of await latestClosures(read, cutoff)) {
    const row = await outcome(read, pr);
    rows.push(row);
    const counts = totals[row.authorship];
    counts.closed++;
    if (row.outcome === 'merged') counts.merged++;
    if (row.rework) counts.rework++;
  }
  return { cutoff, totals, rows };
}

// Read-only local collection: let gh own the credential, never export it.
async function localGithub(query, variables) {
  const { execFileSync } = await import('node:child_process');
  const input = JSON.stringify({ query, variables: { owner: 'tehioant', name: 'workflow-factory', ...variables } });
  const response = execFileSync('gh', ['api', '--hostname', 'github.com', 'graphql', '--input', '-'],
    { input, stdio: ['pipe', 'pipe', 'pipe'], timeout: 30000 });
  const { data, errors } = JSON.parse(response);
  if (errors?.length || !data.repository) throw new Error('Incomplete response');
  return data.repository;
}

async function github(query, variables) {
  const [owner, name] = process.env.GITHUB_REPOSITORY.split('/');
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new Error('Missing token');
  const response = await fetch('https://api.github.com/graphql', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30000),
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables: { owner, name, ...variables } }),
  });
  if (!response.ok) throw new Error('GitHub unavailable');
  const { data, errors } = await response.json();
  if (errors?.length || !data.repository) throw new Error('Incomplete response');
  return data.repository;
}

if (import.meta.main) {
  try {
    if (['monthly', 'local'].includes(process.argv[2])) {
      const read = process.argv[2] === 'local' ? localGithub : github;
      const report = await monthlyReport(read, new Date().toISOString());
      const { writeFileSync } = await import('node:fs');
      writeFileSync('pr-outcomes.json', JSON.stringify(report, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    } else {
      const error = await checkDisclosure(github, Number(process.env.PR_NUMBER));
      if (error) {
        console.error(error);
        process.exitCode = 1;
      }
    }
  } catch {
    console.error('Cannot verify PR metadata. Check read permissions, API availability and pagination.');
    process.exitCode = 1;
  }
}
