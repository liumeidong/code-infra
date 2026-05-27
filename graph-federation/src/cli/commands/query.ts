import path from 'path';
import { getFederationDir } from './init.js';
import { federationImpactFromDbPath } from '../../query/impact.js';
import { federationBlastFromDbPath } from '../../query/blast.js';
import { federationPathFromDbPath } from '../../query/path.js';
import { federationSharedFromDbPath } from '../../query/shared.js';
import { federationContextFromDbPath } from '../../query/context.js';

export interface QueryCommandOptions {
  manifestPath: string;
}

function dbPathForManifest(manifestPath: string): string {
  return path.join(getFederationDir(manifestPath), 'federation.db');
}

export function runQueryImpact(options: QueryCommandOptions & {
  symbol: string;
  maxDepth?: number;
  minScore?: number;
}) {
  return federationImpactFromDbPath(dbPathForManifest(options.manifestPath), options.symbol, {
    maxDepth: options.maxDepth,
    minScore: options.minScore,
  });
}

export function runQueryBlast(options: QueryCommandOptions & {
  node: string;
  maxDepth?: number;
  minScore?: number;
}) {
  return federationBlastFromDbPath(dbPathForManifest(options.manifestPath), options.node, {
    maxDepth: options.maxDepth,
    minScore: options.minScore,
  });
}

export function runQueryPath(options: QueryCommandOptions & {
  from: string;
  to: string;
}) {
  return federationPathFromDbPath(
    dbPathForManifest(options.manifestPath),
    options.from,
    options.to,
  );
}

export function runQueryShared(options: QueryCommandOptions & { resource?: string }) {
  return federationSharedFromDbPath(
    dbPathForManifest(options.manifestPath),
    options.resource,
  );
}

export function runQueryContext(options: QueryCommandOptions & { query: string }) {
  return federationContextFromDbPath(dbPathForManifest(options.manifestPath), options.query);
}
