import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';

const LOCK_FILES = [
  'pyproject.toml',
  'package.json',
  'package-lock.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'pom.xml',
  'build.gradle',
  'docker-compose.yml',
  'docker-compose.yaml',
  'requirements.txt',
  'poetry.lock',
] as const;

const SKIP_DIRS = new Set([
  '.git',
  'node_modules',
  'venv',
  '.venv',
  '__pycache__',
  'dist',
  'build',
  'target',
  '.graph-federation',
  '.codegraph',
]);

async function readLockfileContents(repoPath: string): Promise<string> {
  const parts: string[] = [];
  for (const name of LOCK_FILES) {
    const filePath = path.join(repoPath, name);
    try {
      const content = await fs.readFile(filePath, 'utf-8');
      parts.push(`--- ${name} ---\n${content}`);
    } catch {
      // lockfile absent — skip
    }
  }
  return parts.join('\n');
}

async function listTreeL2(dirPath: string, depth: number, prefix = ''): Promise<string[]> {
  if (depth <= 0) {
    return [];
  }

  let entries: { name: string; isDirectory: () => boolean }[];
  try {
    entries = await fs.readdir(dirPath, { withFileTypes: true });
  } catch {
    return [];
  }

  entries.sort((a, b) => a.name.localeCompare(b.name));
  const lines: string[] = [];

  for (const entry of entries) {
    if (entry.name.startsWith('.') && entry.name !== '.env') {
      continue;
    }
    if (entry.isDirectory() && SKIP_DIRS.has(entry.name)) {
      continue;
    }

    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    lines.push(rel);

    if (entry.isDirectory() && depth > 1) {
      lines.push(...(await listTreeL2(path.join(dirPath, entry.name), depth - 1, rel)));
    }
  }

  return lines;
}

export async function computeStackSignalHash(repoPath: string): Promise<string> {
  const lockfiles = await readLockfileContents(repoPath);
  const tree = (await listTreeL2(repoPath, 2)).join('\n');
  const payload = `${lockfiles}\n--- tree ---\n${tree}`;
  return crypto.createHash('sha256').update(payload, 'utf-8').digest('hex');
}

export async function collectStackSignals(repoPath: string): Promise<{
  hash: string;
  tree: string;
  lockfiles: string;
}> {
  const lockfiles = await readLockfileContents(repoPath);
  const tree = (await listTreeL2(repoPath, 2)).join('\n');
  const hash = crypto.createHash('sha256').update(`${lockfiles}\n--- tree ---\n${tree}`, 'utf-8').digest('hex');
  return { hash, tree, lockfiles };
}
