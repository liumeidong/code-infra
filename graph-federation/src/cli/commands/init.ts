import fs from 'fs';
import path from 'path';
import { openFederationDb } from '../../db/store.js';
import { loadManifest } from '../../manifest/load.js';

export interface InitOptions {
  manifestPath: string;
  repoId?: string;
}

export interface InitResult {
  federationDir: string;
  initializedAt: string;
  reposInitialized: number;
}

export interface FederationMeta {
  manifestPath: string;
  initializedAt: string;
}

function resolveManifestPath(manifestPath: string): string {
  return path.isAbsolute(manifestPath)
    ? manifestPath
    : path.resolve(process.cwd(), manifestPath);
}

function serviceNodeId(repoId: string): string {
  return `${repoId}::svc:${repoId}`;
}

export function getFederationDir(manifestPath: string): string {
  const manifest = loadManifest(manifestPath);
  return path.join(manifest.rootPath, '.graph-federation');
}

export function runInit(options: InitOptions): InitResult {
  const absoluteManifestPath = resolveManifestPath(options.manifestPath);
  const manifest = loadManifest(options.manifestPath);
  const federationDir = path.join(manifest.rootPath, '.graph-federation');

  fs.mkdirSync(path.join(federationDir, 'staging'), { recursive: true });
  fs.mkdirSync(path.join(federationDir, 'l3-cache'), { recursive: true });

  const db = openFederationDb(path.join(federationDir, 'federation.db'));
  const reposToInit = options.repoId
    ? manifest.repos.filter((repo) => repo.id === options.repoId)
    : manifest.repos;

  if (options.repoId && reposToInit.length === 0) {
    db.close();
    throw new Error(`Repo not found: ${options.repoId}`);
  }

  let reposInitialized = 0;
  for (const repo of reposToInit) {
    const nodeId = serviceNodeId(repo.id);
    if (options.repoId && db.nodeExists(nodeId)) {
      continue;
    }

    db.upsertNode({
      id: nodeId,
      type: 'service',
      repoId: repo.id,
      layer: 'meta',
      props: {},
    });
    reposInitialized += 1;
  }
  db.close();

  const initializedAt = new Date().toISOString();
  const meta: FederationMeta = {
    manifestPath: absoluteManifestPath,
    initializedAt,
  };
  fs.writeFileSync(path.join(federationDir, 'meta.json'), JSON.stringify(meta, null, 2));

  return {
    federationDir,
    initializedAt,
    reposInitialized,
  };
}
