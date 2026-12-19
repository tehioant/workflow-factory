import { readFileSync } from 'node:fs';

const runs = 'https://github.com/tehioant/workflow-factory/actions/runs';

function requireField(value, pattern, field) {
  if (typeof value !== 'string' || value.trim() !== value || !pattern.test(value)) {
    throw new Error(`Invalid ${field}`);
  }
}

function claim(seen, key) {
  if (seen.has(key)) throw new Error(`Duplicate evidence: ${key}`);
  seen.add(key);
}

function validate(record) {
  for (const field of ['run', 'attempt', 'job']) requireField(record[field], /^[1-9]\d*$/, field);
  requireField(record.logSha256, /^[a-f0-9]{64}$/, 'logSha256');
  requireField(record.checkout, /^[a-f0-9]{40}$/, 'checkout');
  requireField(record.workspace, /^(root|frontend|rust)$/, 'workspace');
  requireField(record.platform, /^\S+\/\S+$/, 'platform');
  if (!Array.isArray(record.cases)) throw new Error('Invalid cases');
  if (record.workspace === 'rust' && record.missing !== undefined) {
    if (record.missing !== 'Rust bindings or toolchain' || record.cases.length)
      throw new Error('Invalid Rust gap');
    return;
  }
  const tools =
    record.workspace === 'rust'
      ? /^rustc \d+\.\d+\.\d+ cargo \d+\.\d+\.\d+$/
      : /^node \d+\.\d+\.\d+ npm \d+\.\d+\.\d+$/;
  requireField(record.toolchain, tools, 'toolchain');
  requireField(record.options, /^\S+\/.+$/, 'options');
}

export function compare(records) {
  if (!Array.isArray(records)) throw new Error('Invalid input: expected an array');
  let excluded = 0;
  const seen = new Set();
  const digests = new Map();
  const groups = new Map();
  for (const record of records) {
    if (['cancelled', 'timed_out', 'infrastructure', 'skipped'].includes(record.conclusion)) {
      excluded++;
      continue;
    }
    requireField(record.conclusion, /^(success|failure)$/, 'conclusion');
    validate(record);
    const { run, job, checkout, workspace, platform, toolchain, options } = record;
    const attempt = `${run}/${record.attempt}`;
    const evidence = `${runs}/${run}/job/${job}`;
    claim(seen, `attempt ${attempt}`);
    claim(seen, `job ${job}`);
    claim(seen, `log ${record.logSha256}`);
    if (workspace === 'rust' && record.missing) {
      excluded++;
      continue;
    }
    digests.set(attempt, record.logSha256);
    const ids = new Set();
    for (const { id, outcome } of record.cases) {
      const pattern =
        workspace === 'rust'
          ? /^[\p{XID_Continue}-]+\/[\w+-]+ :: [\p{XID_Continue}#]+(?:::[\p{XID_Continue}#]+)*$/u
          : /^\S+ :: \S.*$/;
      requireField(id, pattern, 'case ID');
      requireField(outcome, /^(pass|fail)$/, 'outcome');
      claim(ids, id);
      const identity = { checkout, workspace, platform, toolchain, options, id };
      const key = JSON.stringify(identity);
      if (!groups.has(key)) groups.set(key, { ...identity, observations: [] });
      groups.get(key).observations.push({ attempt, outcome, evidence });
    }
  }
  let history = 'insufficient';
  const results = [...groups.values()];
  const triage = [];
  for (const [index, group] of results.entries()) {
    if (group.observations.length < 2) {
      group.status = 'insufficient';
      continue;
    }
    history = 'comparable';
    const outcomes = new Set(group.observations.map((item) => item.outcome));
    group.status = outcomes.size > 1 ? 'suspected' : 'consistent';
    if (group.status === 'suspected') {
      triage.push({
        group: index,
        owner: null,
        issue: null,
        state: group.status,
        logs: group.observations.map((item) => digests.get(item.attempt)),
      });
    }
  }
  return { history, excluded, groups: results, triage };
}

if (import.meta.main) {
  try {
    if (process.argv.length < 3)
      throw new Error('Usage: node scripts/flaky-tests.mjs history.json [more.json ...]');
    const records = process.argv.slice(2).flatMap((file) => {
      const archive = JSON.parse(readFileSync(file, 'utf8'));
      if (!Array.isArray(archive)) throw new Error('Invalid archive: expected an array');
      return archive;
    });
    console.log(JSON.stringify(compare(records), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
