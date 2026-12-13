import { lstat, readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const registry = 'https://registry.npmjs.org';
const packageName = '@openai/codex'; // Only this reviewed public package may be sent.
const artifacts = ['darwin', 'linux', 'win32'].flatMap(os =>
  ['arm64', 'x64'].map(cpu => `${os}-${cpu}`),
);
const maxBytes = 256 * 1024;

function requireValid(condition) {
  if (!condition) throw new Error('Invalid runtime inventory or advisory report');
}

function inventory(lock) {
  requireValid(lock.lockfileVersion === 3 && Object.keys(lock.packages).length === 2 + artifacts.length);
  const root = lock.packages[''];
  const base = lock.packages[`node_modules/${packageName}`];
  const version = base.version;
  requireValid(
    typeof version === 'string' && version.length < 24 && /^\d+\.\d+\.\d+$/.test(version) &&
      root.name === 'workflow-factory-runtime' &&
      Object.keys(root.dependencies).length === 1 && root.dependencies[packageName] === version &&
      Object.keys(base.optionalDependencies).length === artifacts.length,
  );
  const versions = [version];
  for (const artifact of artifacts) {
    const alias = `${packageName}-${artifact}`;
    const exact = `${version}-${artifact}`;
    const record = lock.packages[`node_modules/${alias}`];
    requireValid(base.optionalDependencies[alias] === `npm:${packageName}@${exact}` &&
      record.name === packageName && record.version === exact && record.optional === true);
    versions.push(exact);
  }
  for (const [path, record] of Object.entries(lock.packages)) {
    if (!path) continue;
    requireValid(record.resolved === `${registry}/@openai/codex/-/codex-${record.version}.tgz` &&
      /^sha512-[A-Za-z0-9+/]{86}==$/.test(record.integrity) && !record.link);
  }
  return versions;
}

async function advisoryReport(payload) {
  const response = await fetch(`${registry}/-/npm/v1/security/advisories/bulk`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(payload),
    redirect: 'error',
    signal: AbortSignal.timeout(12_000),
  });
  // npm's Bulk endpoint can omit Content-Type even on successful JSON replies.
  const contentType = response.headers.get('content-type');
  requireValid(response.status === 200 && (contentType === null || /^application\/json\b/i.test(contentType)));
  const chunks = [];
  let bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.length;
    requireValid(bytes <= maxBytes);
    chunks.push(chunk);
  }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
}

export async function auditRuntime(lock, request = advisoryReport) {
  const versions = inventory(lock);
  const report = await request({ [packageName]: versions });
  requireValid(report !== null && typeof report === 'object' && !Array.isArray(report));
  const ids = new Set();
  for (const [name, advisories] of Object.entries(report)) {
    requireValid(name === packageName && Array.isArray(advisories) && advisories.length > 0);
    for (const item of advisories) {
      requireValid(item && (!Object.hasOwn(item, 'name') || item.name === name) &&
        Number.isSafeInteger(item.id) && item.id > 0 &&
        ['info', 'low', 'moderate', 'high', 'critical'].includes(item.severity) &&
        typeof item.vulnerable_versions === 'string' && item.vulnerable_versions.trim().length > 0);
      ids.add(item.id);
    }
  }
  return { versions: versions.length, ids: [...ids].sort((a, b) => a - b) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.versions.node !== '24.22.3') throw new Error('Unexpected Node version');
    const lockPath = new URL('../../runtime/package-lock.json', import.meta.url);
    const stats = await lstat(lockPath);
    requireValid(stats.isFile() && stats.size <= maxBytes);
    const lock = JSON.parse(await readFile(lockPath));
    const { versions, ids } = await auditRuntime(lock);
    if (ids.length) {
      console.error(`Runtime npm findings: ${ids.length} direct advisory ID(s) (${ids.join(', ')}), ${versions} locked variants.`);
      process.exitCode = 1;
    } else {
      console.log(`Runtime npm clean: ${versions} locked variants checked in the public advisory registry.`);
    }
  } catch {
    console.error('Runtime npm unavailable: check the Node pin, reviewed runtime lock inventory, or public advisory registry.');
    process.exitCode = 2;
  }
}
