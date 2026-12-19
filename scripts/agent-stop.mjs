import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';

function command(program, args) {
  return execFileSync(program, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function present(path) {
  if (!lstatSync(path, { throwIfNoEntry: false })) return false;
  if (realpathSync(path) !== resolve(path) || !lstatSync(path).isFile()) throw Error(`Review non-file: ${path}`);
  return true;
}

export function agentStop(event, run = command, exists = present) {
  if (event.hook_event_name !== 'Stop') throw Error('Expected Codex Stop input');
  // stop_hook_active is not a waiver: inspect the current tree every time.
  const tracked = run('git', ['diff', '--name-only', '--no-renames', '-z', 'HEAD', '--']);
  const added = run('git', ['ls-files', '--others', '--exclude-standard', '-z']);
  const paths = (tracked + added).split('\0').filter(Boolean);
  if (!paths.length) return 0;
  if (paths.some(path => /(?:\.md$|(?:^|\/)package\.json$|^scripts\/guides\.mjs$)/i.test(path)
    || !exists(path))) {
    run(process.execPath, ['scripts/guides.mjs']);
  }
  for (const path of paths) {
    if (!/\.[cm]?js$/.test(path) || !exists(path)) continue;
    run(process.execPath, ['--check', '--', path]);
  }
  if (tracked) run('git', ['diff', '--check', 'HEAD', '--']);
  return 0;
}

if (import.meta.main === undefined) throw Error('Use the pinned Node version');
if (import.meta.main) {
  try {
    agentStop(JSON.parse(readFileSync(0, 'utf8')));
  } catch (error) {
    const reason = error instanceof Error ? error.message.split('\n')[0] : 'Unknown error';
    console.error('Offline check failed or unavailable. Fix and retry:', reason);
    process.exitCode = 2;
  }
}
