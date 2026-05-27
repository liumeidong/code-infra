import fs from 'fs';
import os from 'os';
import path from 'path';
import { parse } from 'yaml';
import { ManifestSchema, type Manifest, type RepoEntry } from './schema.js';

function expandTilde(value: string): string {
  if (value === '~') {
    return os.homedir();
  }
  if (value.startsWith('~/') || value.startsWith('~\\')) {
    return path.join(os.homedir(), value.slice(2));
  }
  return value;
}

export function resolveManifestRoot(root: string, manifestDir: string): string {
  const expanded = expandTilde(root);
  if (path.isAbsolute(expanded)) {
    return path.resolve(expanded);
  }
  return path.resolve(manifestDir, expanded);
}

export function loadManifest(manifestPath: string): Manifest {
  const absoluteManifestPath = path.isAbsolute(manifestPath)
    ? manifestPath
    : path.resolve(process.cwd(), manifestPath);
  const manifestDir = path.dirname(absoluteManifestPath);
  const raw = fs.readFileSync(absoluteManifestPath, 'utf8');
  const parsed = ManifestSchema.parse(parse(raw));
  const expandedRoot = resolveManifestRoot(parsed.root, manifestDir);
  const repos: RepoEntry[] = parsed.repos.map((repo) => ({
    ...repo,
    absolutePath: path.join(expandedRoot, repo.path),
  }));

  return {
    ...parsed,
    rootPath: expandedRoot,
    repos,
  };
}
