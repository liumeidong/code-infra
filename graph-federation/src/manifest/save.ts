import fs from 'fs';
import path from 'path';
import { stringify } from 'yaml';
import { ManifestSchema, type Manifest } from './schema.js';

export type ManifestWriteInput = {
  version: 1;
  org: string;
  root: string;
  strict_profile?: boolean;
  env_map?: Record<string, string>;
  repos: Array<{
    id: string;
    path: string;
    kind: 'frontend' | 'backend' | 'infra';
    languages: string[];
    codegraph?: boolean;
    profile_override?: string;
  }>;
};

export function saveManifest(manifestPath: string, input: ManifestWriteInput): void {
  const parsed = ManifestSchema.parse(input);
  const absolute = path.isAbsolute(manifestPath)
    ? manifestPath
    : path.resolve(process.cwd(), manifestPath);
  const tmpPath = `${absolute}.tmp`;
  const yaml = stringify(parsed);
  fs.writeFileSync(tmpPath, yaml, 'utf8');
  fs.renameSync(tmpPath, absolute);
}

export function manifestToWriteInput(manifest: Manifest): ManifestWriteInput {
  return {
    version: manifest.version,
    org: manifest.org,
    root: manifest.root,
    strict_profile: manifest.strict_profile,
    env_map: manifest.env_map,
    repos: manifest.repos.map((repo) => ({
      id: repo.id,
      path: repo.path,
      kind: repo.kind,
      languages: repo.languages,
      codegraph: repo.codegraph,
      profile_override: repo.profile_override,
    })),
  };
}
