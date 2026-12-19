import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { posix, resolve } from 'node:path';

const required = ['AGENTS.md', 'desktop/AGENTS.md', 'runtime/AGENTS.md'];

function prose(text, review) {
  let fence;
  return text.split(/\r?\n/).map((line, index) => {
    const mark = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (!fence && !mark) return line;
    if (!fence) {
      fence = mark[1];
      review?.(index);
    } else if (mark && mark[1].startsWith(fence) && !mark[2].trim()) fence = undefined;
    return '';
  });
}

function anchors(lines) {
  const ids = new Set();
  for (const line of lines) {
    const heading = /^ {0,3}#{1,6}\s+(.+)/.exec(line);
    if (!heading) continue;
    const slug = heading[1].replace(/\s+#+\s*$/, '').trim().toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}_ -]/gu, '').replaceAll(' ', '-');
    let id = slug;
    for (let i = 1; ids.has(id); i++) id = `${slug}-${i}`;
    ids.add(id);
  }
  return ids;
}

function instructions(line, directory, has, files, read, report) {
  let cwd = directory;
  for (const match of line.matchAll(/from (?:the )?(?:repository )?root\b|`([^`]+)`/gi)) {
    const code = match[1];
    if (!code) {
      cwd = '.';
      continue;
    }
    const review = () => report(`review unsupported example: ${code}`);
    if (/(?:^|\s)\//.test(code)) {
      review();
      continue;
    }
    const from = /\bfrom\s+$/i.test(line.slice(0, match.index));
    if (from) cwd = '.';
    const script = /^npm (?:--prefix ([\w./-]+) )?run (?:--no-if-present )?([\w:.-]+)$/.exec(code);
    if (script) {
      const manifest = posix.join(cwd, script[1] ?? '.', 'package.json');
      try {
        const scripts = files.has(manifest) && JSON.parse(read(manifest)).scripts;
        if (typeof scripts?.[script[2]] === 'string') continue;
      } catch { /* Missing or malformed workspace metadata is not evidence. */ }
      report(`missing script ${script[2]} in ${manifest}`);
    } else if (/^node\s/.test(code)) {
      const paths = code.split(/\s+/).slice(1).filter(word => !['--experimental-strip-types', '--test', '--test-reporter=tap'].includes(word));
      if (!paths.length || paths.some(path => !/^[\w./-]+\.[cm]?[jt]s$/.test(path))) review();
      else for (const path of paths) {
        if (!files.has(posix.join(cwd, path))) report(`missing ${path} from ${cwd}`);
      }
    } else if (/^[\w./-]+$/.test(code) && /\/|\.\w+$/.test(code)) {
      const path = posix.join(cwd, code);
      if (!has(path) || (from && files.has(path))) report(`missing ${code} from ${cwd}`);
      if (from) cwd = path;
    } else if (!/^[\w-]+$/.test(code)) review();
  }
}

export function checkGuides(paths, read) {
  const errors = [];
  const files = new Set(paths);
  const directories = new Set(['.']);
  for (const file of files) {
    for (let dir = posix.dirname(file); !directories.has(dir); dir = posix.dirname(dir)) directories.add(dir);
  }
  const has = path => files.has(path) || directories.has(path.replace(/\/$/, ''));
  const documents = new Map();
  for (const path of paths.filter(path => /\.md$/i.test(path))) {
    const review = index => errors.push(`${path}:${index + 1}: review unsupported guide fence; use inline code`);
    documents.set(path, prose(read(path), required.includes(path) ? review : undefined));
  }
  for (const path of required) {
    if (!documents.has(path)) errors.push(`${path}:1: missing required guide`);
  }
  for (const [source, lines] of documents) {
    const directory = posix.dirname(source);
    lines.forEach((line, index) => {
      const report = message => errors.push(`${source}:${index + 1}: ${message}`);
      if (required.includes(source)) instructions(line, directory, has, files, read, report);
      const visible = line.replace(/`[^`]*`/g, '');
      for (const match of visible.matchAll(/\]\((<[^>]+>|[^\s)]+)(?:\s+"[^"]*")?\)|^ {0,3}\[[^\]]+\]:\s*(\S+)/g)) {
        const destination = match[1] ?? match[2];
        const target = destination.replace(/^<|>$/g, '');
        if (/^(?:[a-z][\w+.-]*:|\/\/)/i.test(target)) continue;
        try {
          const [url, ...parts] = target.split('#');
          const fragment = parts.join('#');
          const file = decodeURIComponent(url.split('?')[0]);
          const path = file ? posix.join(directory, file) : source;
          if (file.startsWith('/') || !has(path)) report(`missing ${destination} (${path})`);
          else if (fragment && !anchors(documents.get(path) ?? []).has(decodeURIComponent(fragment))) {
            report(`missing anchor ${destination} (${path})`);
          }
        } catch { report(`invalid link ${destination}`); }
      }
    });
  }
  return errors;
}

if (import.meta.main === undefined) throw Error('Use the pinned Node version');
if (import.meta.main) {
  const paths = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0')
    .filter(path => path && lstatSync(path, { throwIfNoEntry: false })?.isFile());
  const errors = checkGuides(paths, path => {
    if (realpathSync(path) !== resolve(path)) throw Error(`Review symlink: ${path}`);
    return readFileSync(path, 'utf8');
  });
  for (const error of errors) console.error(error);
  if (errors.length) process.exitCode = 1;
}
