import fs from 'fs';
import path from 'path';
import { mergeStagingToDb } from '../../aggregator/merge.js';
import { runSyncPipeline, type SyncLayer } from '../../aggregator/pipeline.js';
import { loadManifest } from '../../manifest/load.js';

export interface SyncOptions {
  manifestPath: string;
  repoId?: string;
  layer?: SyncLayer;
  dryRun?: boolean;
}

export interface SyncResult {
  federationDir: string;
  reposSynced: string[];
  nodesWritten: number;
  edgesWritten: number;
  linkerEdges: number;
  httpEdges: number;
  mqEdges: number;
  grpcEdges: number;
  dryRun: boolean;
}

function appendSyncLog(
  federationDir: string,
  summary: Omit<SyncResult, 'federationDir' | 'dryRun'>,
): void {
  const logPath = path.join(federationDir, 'sync.log');
  const line = `[${new Date().toISOString()}] repos=${summary.reposSynced.join(',')} nodes=${summary.nodesWritten} staging_edges=${summary.edgesWritten} linker=${summary.linkerEdges} http=${summary.httpEdges} mq=${summary.mqEdges} grpc=${summary.grpcEdges}\n`;
  fs.appendFileSync(logPath, line);
}

export async function runSync(options: SyncOptions): Promise<SyncResult> {
  const manifest = loadManifest(options.manifestPath);
  const pipeline = await runSyncPipeline({
    manifestPath: options.manifestPath,
    repoId: options.repoId,
    layer: options.layer,
    dryRun: options.dryRun,
  });

  let nodesWritten = 0;
  let edgesWritten = 0;
  let linkerEdges = 0;
  let httpEdges = 0;
  let mqEdges = 0;
  let grpcEdges = 0;

  if (!options.dryRun) {
    const mergeResult = await mergeStagingToDb({
      federationRoot: pipeline.federationDir,
      dbPath: path.join(pipeline.federationDir, 'federation.db'),
      envMap: manifest.env_map,
    });
    nodesWritten = mergeResult.nodesUpserted;
    edgesWritten = mergeResult.stagingEdgesUpserted;
    linkerEdges = mergeResult.linkerEdgesUpserted;
    httpEdges = mergeResult.httpEdges;
    mqEdges = mergeResult.mqEdges;
    grpcEdges = mergeResult.grpcEdges;
  }

  const result: SyncResult = {
    federationDir: pipeline.federationDir,
    reposSynced: pipeline.reposSynced.map((repo) => repo.repoId),
    nodesWritten,
    edgesWritten,
    linkerEdges,
    httpEdges,
    mqEdges,
    grpcEdges,
    dryRun: options.dryRun === true,
  };

  if (!options.dryRun) {
    appendSyncLog(pipeline.federationDir, result);
  }

  return result;
}
