import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { posix as path } from 'node:path';

const approved = file => /^(?:desktop\/)?docs\/[\w./-]+\.md$/.test(file) && !file.endsWith('/AGENTS.md') && file !== 'docs/ai-and-review.md';

function moves(before, after) {
  const result = new Map();
  const matches = (files, id) => [...files.keys()].filter(file => files.get(file) === id);
  for (const [file, id] of before) {
    if (!id || !approved(file) || after.has(file) || matches(before, id).length !== 1) continue;
    const targets = matches(after, id);
    if (targets.length === 1 && approved(targets[0]) && !before.has(targets[0])) result.set(file, targets[0]);
  }
  return result;
}

// One link per proposal. Ignore code samples, complex URLs and changed targets.
export function repair(before, after, read) {
  const renamed = moves(before, after);
  if (!renamed.size) return null;
  for (const [file, id] of after) {
    if (!id || !approved(file)) continue;
    const content = read(id);
    // Do not guess Markdown context across HTML comment boundaries.
    if (content.includes('<!--')) continue;
    const lines = content.split('\n');
    const dir = path.dirname(file);
    let fence;
    for (const [i, line] of lines.entries()) {
      if (fence) {
        if (fence.test(line)) fence = undefined;
        continue;
      }
      const marker = line.match(/^ {0,3}(`{3,}|~{3,})/)?.[1];
      if (marker) fence = new RegExp(`^ {0,3}${marker[0]}{${marker.length},}\\s*$`);
      if (fence || /^(?:    |\t|>)/.test(line) || line.includes('`') || line.includes('\\')) continue;
      for (const link of line.matchAll(/(?<!!)\[[^\]]+\]\((?!\/)([\w./-]+\.md)(#[\w-]+)?\)/g)) {
        const to = renamed.get(path.join(dir, link[1]));
        if (!to || to === file) continue;
        const start = link.index + link[0].indexOf('](') + 2;
        lines[i] = line.slice(0, start) + path.relative(dir, to) + line.slice(start + link[1].length);
        return { path: file, content: lines.join('\n') };
      }
    }
  }
  return null;
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
function files(ref) {
  const files = new Map();
  for (const entry of git('ls-tree', '-rz', ref).split('\0')) {
    const match = entry.match(/^(\d+) blob (\w+)\t(.+)$/s);
    if (match) files.set(match[3], match[1] === '100644' ? match[2] : null);
  }
  return files;
}

const repository = 'tehioant/workflow-factory';
async function api(route, payload) {
  const response = await fetch(`https://api.github.com/repos/${repository}/${route}`, {
    headers: { authorization: `Bearer ${process.env.REPAIR_TOKEN}`, 'content-type': 'application/json' },
    method: payload ? 'POST' : 'GET', body: JSON.stringify(payload), redirect: 'error', signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`Repair request failed (${response.status}); inspect branch and PR before retry`);
  return response.json();
}

export async function propose(change, head, baseTree, request) {
  if (!change) return 'No eligible repair';
  const branch = 'maintenance/link-' + createHash('sha256').update(JSON.stringify(change)).digest('hex').slice(0, 20);
  const matches = await request(`pulls?state=all&head=tehioant:${branch}`);
  if (matches.length) return 'Already proposed';
  if ((await request('git/ref/heads/main')).object.sha !== head) throw new Error('Main moved');
  const tree = await request('git/trees', { base_tree: baseTree,
    tree: [{ ...change, mode: '100644', type: 'blob' }] });
  const title = 'docs: follow an exact documentation rename';
  const commit = await request('git/commits', { message: title, tree: tree.sha, parents: [head] });
  // Create only. An orphaned branch after an interrupted request needs manual reconciliation.
  await request('git/refs', { ref: `refs/heads/${branch}`, sha: commit.sha });
  const body = `## Summary
Repair one relative link in ${change.path} after an exact documentation rename.

## Related issue
N/A

## Verification
The scheduled repair checked unique blob identity on ${head}. For ${commit.sha},
guide checks, source tests, CI, packaging and manual runtime checks have not run.
Check the destination and anchor in review and require normal CI before merge.

## AI assistance and risk
AI-Assistance: none
Affected scope: N/A
Human verification: pending

Risk: Routine documentation link change only.
Review evidence: base ${head}, head ${commit.sha}, path ${change.path}. No override; risk script not run and independent review outstanding.`;
  return (await request('pulls', { head: branch, base: 'main', title, body, draft: false })).html_url;
}

if (import.meta.main) {
  const head = git('rev-parse', 'HEAD').trim();
  const base = git('rev-list', '--first-parent', '-21', head).trim().split('\n').at(-1);
  const change = repair(files(base), files(head), id => git('cat-file', 'blob', id));
  if (process.argv[2] === '--propose') {
    const env = process.env;
    if (!env.REPAIR_TOKEN || env.GITHUB_EVENT_NAME !== 'schedule' || env.GITHUB_REPOSITORY !== repository ||
        env.GITHUB_REF !== 'refs/heads/main' || env.GITHUB_SHA !== head) throw new Error('Proposal disabled');
    console.log(await propose(change, head, git('rev-parse', 'HEAD^{tree}').trim(), api));
  } else console.log(change?.path ?? 'No eligible repair');
}
