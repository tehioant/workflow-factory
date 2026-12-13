import { execFileSync } from 'node:child_process';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
const paths = git('diff', '--cached', '--name-only', '--no-renames', '--diff-filter=ACMT', '-z')
  .split('\0')
  .filter((path) => /^(?:desktop\/src\/.*\.(?:js|ts|svelte)|runtime\/.*\.(?:js|mjs|cjs))$/s.test(path));

if (paths.length > 0) {
  const prettier = await import('prettier');
  const { ESLint } = await import('eslint');
  const eslint = new ESLint();
  const lint = await eslint.loadFormatter('stylish');
  const results = [];
  for (const path of paths) {
    const mode = git('ls-files', '--stage', '--', `:(literal)${path}`).slice(0, 6);
    if (mode !== '100644' && mode !== '100755') {
      throw new Error(`Not a regular staged source file: ${JSON.stringify(path)}`);
    }
    const source = git('show', `:${path}`);
    const info = await prettier.getFileInfo(path, { ignorePath: '.prettierignore' });
    if (!info.ignored) {
      const config = await prettier.resolveConfig(path);
      if (!(await prettier.check(source, { ...config, filepath: path }))) {
        process.stderr.write(`Format: ${JSON.stringify(path)} (format the file and stage it again)\n`);
        process.exitCode = 1;
      }
    }
    results.push(...(await eslint.lintText(source, { filePath: path, warnIgnored: false })));
  }
  if (results.some((result) => result.errorCount || result.warningCount)) {
    process.stderr.write(lint.format(results));
    process.exitCode = 1;
  }
}
