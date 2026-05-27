import fs from 'fs';
import path from 'path';
import { openFederationDb } from '../../db/store.js';
import type { FederationMeta } from './init.js';
import { getFederationDir } from './init.js';

export interface StatusOptions {
  manifestPath: string;
}

export type StatusResult =
  | { ready: true; repos: number; initializedAt: string }
  | { ready: false; reason: string };

export function runStatus(options: StatusOptions): StatusResult {
  const federationDir = getFederationDir(options.manifestPath);
  const metaPath = path.join(federationDir, 'meta.json');
  const dbPath = path.join(federationDir, 'federation.db');

  if (!fs.existsSync(metaPath) || !fs.existsSync(dbPath)) {
    return { ready: false, reason: 'not initialized' };
  }

  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as FederationMeta;
  const db = openFederationDb(dbPath);
  const repos = db.countNodes({ type: 'service' });
  db.close();

  return {
    ready: true,
    repos,
    initializedAt: meta.initializedAt,
  };
}
