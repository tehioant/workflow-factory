const repo = 'tehioant/workflow-factory';
const repositoryId = '1439290566';
const operatorId = '47829208';

export async function assign({ operator, issue, updated, minutes }, read, claim) {
  if (operator !== operatorId || !/^[1-9]\d{0,8}$/.test(issue) || !/^(?:[1-9]|10)$/.test(minutes) ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(updated)) {
    throw new Error('Assignment refused: check operator, issue, revision and 1–10 minute limit');
  }
  const ticket = await read(issue);
  if (ticket.number !== Number(issue) || ticket.pull_request || ticket.state !== 'open' ||
      ticket.updated_at !== updated || !ticket.labels.some(label => label.name === 'ready-for-agent')) {
    throw new Error('Assignment refused: refresh issue revision and eligibility');
  }
  // Stable across workflow retries and budget changes. The worker must atomically
  // reserve this key and enforce its remaining budget before accepting work.
  const key = `${repositoryId}-${issue}-${updated.replace(/\D/g, '')}`;
  const receipt = await claim({ key, issue: Number(issue), updated, minutes: Number(minutes), mode: 'local-only' })
    .catch(() => null);
  if (receipt?.key !== key || !['accepted', 'started'].includes(receipt.state)) {
    throw new Error(`Not confirmed: reconcile ${key} with the worker before any further dispatch`);
  }
  return `${receipt.state}: ${key}`;
}

if (import.meta.main) {
  const env = process.env;
  if (env.GITHUB_REPOSITORY !== repo || env.GITHUB_REPOSITORY_ID !== repositoryId ||
      env.GITHUB_REF !== 'refs/heads/main' || env.GITHUB_EVENT_NAME !== 'workflow_dispatch' ||
      env.GITHUB_RUN_ATTEMPT !== '1' || env.GITHUB_ACTOR !== env.GITHUB_TRIGGERING_ACTOR ||
      !env.GH_TOKEN || !env.WORKER_TOKEN || !env.WORKER_ORIGIN) throw new Error('Dispatch disabled');
  const origin = new URL(env.WORKER_ORIGIN);
  if (origin.protocol !== 'https:' || origin.origin !== env.WORKER_ORIGIN) throw new Error('Expected approved HTTPS origin');
  const request = { operator: env.GITHUB_ACTOR_ID, issue: env.ISSUE, updated: env.UPDATED, minutes: env.MINUTES };
  const read = async issue => {
    const response = await fetch(`https://api.github.com/repos/${repo}/issues/${issue}`, {
      headers: { authorization: `Bearer ${env.GH_TOKEN}` }, redirect: 'error', signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error('Issue lookup failed; no assignment');
    return response.json();
  };
  const claim = async payload => {
    const response = await fetch(`${origin.origin}/assignments/${payload.key}`, {
      method: 'PUT', redirect: 'error', signal: AbortSignal.timeout(10000), body: JSON.stringify(payload),
      headers: { authorization: `Bearer ${env.WORKER_TOKEN}`, 'content-type': 'application/json', 'if-none-match': '*' },
    });
    return response.status === 201 ? response.json() : null;
  };
  console.log(await assign(request, read, claim));
}
