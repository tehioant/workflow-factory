import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { posix as path } from 'node:path';

const approved = file => /^(?:desktop\/)?docs\/[\w./-]+\.md$/.test(file) && !file.endsWith('/AGENTS.md');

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
    const lines = read(id).split('\n');
    const dir = path.dirname(file);
    let fence;
    for (const [i, line] of lines.entries()) {
      if (fence) {
        if (line.trim().startsWith(fence)) fence = undefined;
        continue;
      }
      fence = line.match(/^\s*(`{3,}|~{3,})/)?.[1];
      if (fence || /^(?:    |\t|>)/.test(line) || line.includes('`')) continue;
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

export async function propose(change, exists, create) {
  if (!change) return 'No eligible repair';
  const branch = 'maintenance/link-' + createHash('sha256').update(JSON.stringify(change)).digest('hex').slice(0, 20);
  if (await exists(branch)) return 'Already proposed';
  return create(branch, change);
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

async function existing(branch) {
  const matches = await api(`pulls?state=all&head=tehioant:${branch}`);
  return matches.length > 0;
}

async function create(branch, change) {
  const head = process.env.GITHUB_SHA;
  if ((await api('git/ref/heads/main')).object.sha !== head) throw new Error('Main moved');
  const tree = await api('git/trees', { base_tree: git('rev-parse', 'HEAD^{tree}').trim(),
    tree: [{ ...change, mode: '100644', type: 'blob' }] });
  const title = 'docs: follow an exact documentation rename';
  const commit = await api('git/commits', { message: title, tree: tree.sha, parents: [head] });
  // Create only. An orphaned branch after an interrupted request needs manual reconciliation.
  await api('git/refs', { ref: `refs/heads/${branch}`, sha: commit.sha });
  const body = `Deterministic link repair in ${change.path}. Check the destination and normal CI before merge.\n\nAI-Assistance: none\n\nRisk: Routine. Human review pending.`;
  return (await api('pulls', { head: branch, base: 'main', title, body, draft: false })).html_url;
}

if (import.meta.main) {
  const head = git('rev-parse', 'HEAD').trim();
  const base = git('rev-list', '--first-parent', '-21', head).trim().split('\n').at(-1);
  const change = repair(files(base), files(head), id => git('cat-file', 'blob', id));
  if (process.argv[2] === '--propose') {
    const env = process.env;
    if (!env.REPAIR_TOKEN || env.GITHUB_EVENT_NAME !== 'schedule' || env.GITHUB_REPOSITORY !== repository ||
        env.GITHUB_REF !== 'refs/heads/main' || env.GITHUB_SHA !== head) throw new Error('Proposal disabled');
    console.log(await propose(change, existing, create));
  } else console.log(change?.path ?? 'No eligible repair');
}
