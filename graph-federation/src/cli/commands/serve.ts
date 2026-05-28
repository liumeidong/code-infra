import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { startServer } from '../../server/routes.js';
import { loadManifest } from '../../manifest/load.js';
import { getFederationDir } from './init.js';
import { openQueryDb } from '../../query/shared.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface ServeOptions {
  manifestPath: string;
  port?: number;
}

function resolveManifestPath(manifestPath: string): string {
  return path.isAbsolute(manifestPath)
    ? manifestPath
    : path.resolve(process.cwd(), manifestPath);
}

/** Fail fast with a clear message when better-sqlite3 / federation.db is unusable. */
function verifyFederationDb(manifestPath: string): void {
  const federationDir = getFederationDir(manifestPath);
  const dbPath = path.join(federationDir, 'federation.db');
  if (!fs.existsSync(dbPath)) {
    console.warn(
      `Warning: ${dbPath} not found. Run "graph-federation init" and "graph-federation sync" first.`,
    );
    return;
  }
  const db = openQueryDb(dbPath);
  try {
    db.getAllNodes();
  } finally {
    db.close();
  }
}

export async function runServe(options: ServeOptions): Promise<void> {
  const manifestPath = resolveManifestPath(options.manifestPath);
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Manifest not found: ${manifestPath}`);
  }
  loadManifest(manifestPath);
  verifyFederationDb(manifestPath);

  const webRoot = path.join(__dirname, '../../../dist/web');
  const port = options.port ?? 9473;
  const { url } = await startServer({
    manifestPath,
    webRoot,
    port,
  });
  console.log(`Graph Federation UI: ${url}`);
  console.log('Press Ctrl+C to stop');
}
