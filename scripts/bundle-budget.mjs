import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

// Measured at 5dee7af. See desktop/docs/bundle-budget.md before adjusting.
const baseline = 369_601;
const limit = 370_000;

export function checkBundle(dir) {
  const index = statSync(join(dir, 'index.html'));
  if (!index.isFile() || !index.size) throw new Error('Missing frontend entry point');
  const sizes = { JavaScript: 0, CSS: 0 };
  for (const file of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!/\.(?:[cm]?js|css)$/i.test(file.name)) continue;
    const path = join(file.parentPath, file.name);
    if (!file.isFile()) throw new Error(`Not a regular asset: ${path}`);
    const bytes = statSync(path).size;
    if (!bytes) throw new Error(`Empty asset: ${path}`);
    sizes[/\.css$/i.test(file.name) ? 'CSS' : 'JavaScript'] += bytes;
  }
  for (const [kind, bytes] of Object.entries(sizes)) {
    if (!bytes) throw new Error(`Missing ${kind} output`);
  }
  const total = sizes.JavaScript + sizes.CSS;
  const delta = total - baseline;
  const report = `Frontend: ${total} bytes (limit ${limit}, delta ${delta >= 0 ? '+' : ''}${delta}; JS ${sizes.JavaScript}, CSS ${sizes.CSS})`;
  if (total > limit) throw new Error(`Bundle budget exceeded. ${report}`);
  return report;
}

if (import.meta.main) console.log(checkBundle(join(import.meta.dirname, '../desktop/dist')));
