import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

// Deliberately measure tracked markers, not whether CI ran or a guard passed.
const definitions = {
  'guide links': ['AGENTS.md', 'desktop/AGENTS.md', 'runtime/AGENTS.md'],
  'source gate': ['.github/workflows/ci.yml', 'npm run --no-if-present verify'],
  'secret scan': ['.github/workflows/ci.yml', 'sh scripts/gitleaks.sh range'],
  'static analysis': ['.github/workflows/security.yml', 'bash scripts/security/sast.sh'],
  'generated API': ['desktop/scripts/verify-source.mjs', "'export-types'", "'--check'"],
  'test ceiling': ['desktop/scripts/check-tests.mjs', 'ids.length > 200'],
};

export function compare(current, previous) {
  if (previous === undefined) return { baseline: 'missing', lost: [] };
  if (!isDeepStrictEqual(current.definitions, previous.definitions)) {
    return { baseline: 'incompatible', lost: [] };
  }
  const keys = Object.keys(current.definitions);
  for (const data of [current, previous]) {
    if (keys.some(key => typeof data.signals?.[key] !== 'boolean')) throw new Error('incomplete readiness record');
  }
  return { baseline: 'matched', lost: keys.filter(key => previous.signals[key] && !current.signals[key]) };
}

export function assess(current, file, read = readFileSync) {
  if (!file) return compare(current);
  try {
    const prior = JSON.parse(read(file, 'utf8'));
    if (!/^[a-f0-9]{40}$/.test(prior.commit) || !prior.definitions || !prior.signals) throw Error('Missing evidence');
    return compare(current, prior);
  } catch {
    return { baseline: 'invalid', lost: [] };
  }
}

if (import.meta.main) {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
  const commit = git('rev-parse', 'HEAD').trim();
  const paths = new Set(git('ls-tree', '-r', '-z', '--name-only', commit).split('\0'));
  const signals = {};
  for (const [key, [path, ...markers]] of Object.entries(definitions)) {
    const source = paths.has(path) ? git('show', `${commit}:${path}`) : '';
    signals[key] = markers.every(marker => source.includes(marker));
  }
  const current = { commit, definitions, signals };
  const result = assess(current, process.argv[2]);
  console.log(JSON.stringify({ ...current, ...result }, null, 2));
  console.error(`Readiness markers only. Baseline: ${result.baseline}`);
  for (const name of result.lost) console.error(`Lost guard: ${name}`);
  if (result.baseline === 'invalid' || result.lost.length) process.exitCode = 1;
}
