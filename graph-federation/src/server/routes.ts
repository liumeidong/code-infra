import fs from 'fs';
import path from 'path';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { runStatus } from '../cli/commands/status.js';
import { runInit, getFederationDir } from '../cli/commands/init.js';
import { runSync } from '../cli/commands/sync.js';
import {
  runQueryImpact,
  runQueryBlast,
  runQueryPath,
  runQueryShared,
  runQueryContext,
} from '../cli/commands/query.js';
import { runProfileShow, runProfileRefresh, runProfileConfirm } from '../cli/commands/profile.js';
import { loadManifest } from '../manifest/load.js';
import { saveManifest, manifestToWriteInput, type ManifestWriteInput } from '../manifest/save.js';
import { federationTopologyFromDbPath } from '../query/topology.js';
import { federationRepoSubgraphFromDbPath } from '../query/repo-subgraph.js';
import { openFederationDb } from '../db/store.js';
import { readLastSyncEntry, buildRepoStatuses } from './repo-status.js';
import { serveStatic } from './static.js';
import type { ServerContext } from './context.js';

type JsonRecord = Record<string, unknown>;

function dbPath(ctx: ServerContext): string {
  return path.join(getFederationDir(ctx.manifestPath), 'federation.db');
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

function sendText(res: ServerResponse, status: number, body: string): void {
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function sendNoContent(res: ServerResponse): void {
  res.writeHead(204);
  res.end();
}

async function readJsonBody<T>(req: IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) {
    return {} as T;
  }
  return JSON.parse(raw) as T;
}

function sendApiError(res: ServerResponse, error: unknown): void {
  if (error instanceof Error) {
    sendJson(res, 400, { error: error.message });
    return;
  }
  sendJson(res, 500, { error: 'Internal server error' });
}

function parseSyncLogLimit(urlObj: URL): number {
  const raw = urlObj.searchParams.get('limit');
  if (!raw) return 50;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return 50;
  return Math.min(Math.floor(parsed), 2000);
}

function readLastSyncLogLines(manifestPath: string, limit: number): string[] {
  const logPath = path.join(getFederationDir(manifestPath), 'sync.log');
  if (!fs.existsSync(logPath)) {
    return [];
  }
  const content = fs.readFileSync(logPath, 'utf8');
  const lines = content
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => line.length > 0);
  if (lines.length <= limit) {
    return lines;
  }
  return lines.slice(lines.length - limit);
}

function getEdgeExplanation(manifestPath: string, edgeId: string): { found: boolean; edge_id: string; edge?: unknown } {
  const db = openFederationDb(path.join(getFederationDir(manifestPath), 'federation.db'));
  try {
    const edge = db.getEdge(edgeId);
    if (!edge) {
      return { found: false, edge_id: edgeId };
    }
    return { found: true, edge_id: edgeId, edge };
  } finally {
    db.close();
  }
}

async function handleApiRequest(
  ctx: ServerContext,
  req: IncomingMessage,
  res: ServerResponse,
  urlObj: URL,
): Promise<boolean> {
  const method = req.method ?? 'GET';
  const pathname = urlObj.pathname;

  if (!pathname.startsWith('/api/')) {
    return false;
  }

  try {
    if (method === 'GET' && pathname === '/api/meta') {
      const manifest = loadManifest(ctx.manifestPath);
      const status = runStatus({ manifestPath: ctx.manifestPath });
      sendJson(res, 200, {
        org: manifest.org,
        manifestPath: ctx.manifestPath,
        root: manifest.root,
        ready: status.ready,
        initializedAt: status.ready ? status.initializedAt : undefined,
      });
      return true;
    }

    if (method === 'GET' && pathname === '/api/manifest') {
      const manifest = loadManifest(ctx.manifestPath);
      sendJson(res, 200, manifestToWriteInput(manifest));
      return true;
    }

    if (method === 'PUT' && pathname === '/api/manifest') {
      const body = await readJsonBody<ManifestWriteInput>(req);
      saveManifest(ctx.manifestPath, body);
      const updated = loadManifest(ctx.manifestPath);
      sendJson(res, 200, manifestToWriteInput(updated));
      return true;
    }

    if (method === 'POST' && pathname === '/api/init') {
      const body = await readJsonBody<{ repoId?: string }>(req);
      const result = runInit({ manifestPath: ctx.manifestPath, repoId: body.repoId });
      sendJson(res, 200, result);
      return true;
    }

    if (method === 'POST' && pathname === '/api/sync') {
      const body = await readJsonBody<{ repoId?: string; layer?: 'code' | 'integration' | 'l3'; dryRun?: boolean }>(req);
      const result = await runSync({
        manifestPath: ctx.manifestPath,
        repoId: body.repoId,
        layer: body.layer,
        dryRun: body.dryRun,
      });
      sendJson(res, 200, result);
      return true;
    }

    if (method === 'GET' && pathname === '/api/status') {
      const manifest = loadManifest(ctx.manifestPath);
      const status = runStatus({ manifestPath: ctx.manifestPath });
      const lastSync = readLastSyncEntry(ctx.manifestPath);
      const repos = buildRepoStatuses({
        repos: manifest.repos,
        lastSyncedRepos: lastSync?.repos ?? [],
        pathExists: (p) => fs.existsSync(p),
      });
      sendJson(res, 200, {
        ready: status.ready,
        status,
        lastSync,
        repos,
        stats: {
          repoCount: manifest.repos.length,
          okRepos: repos.filter((row) => row.status === 'ok').length,
          errorRepos: repos.filter((row) => row.status === 'error').length,
          neverRepos: repos.filter((row) => row.status === 'never').length,
        },
      });
      return true;
    }

    if (method === 'GET' && pathname === '/api/graph/topology') {
      sendJson(res, 200, federationTopologyFromDbPath(dbPath(ctx)));
      return true;
    }

    if (method === 'GET' && pathname.startsWith('/api/graph/repo/')) {
      const repoId = decodeURIComponent(pathname.slice('/api/graph/repo/'.length));
      sendJson(res, 200, federationRepoSubgraphFromDbPath(dbPath(ctx), repoId));
      return true;
    }

    if (method === 'GET' && pathname.startsWith('/api/edges/')) {
      const edgeId = decodeURIComponent(pathname.slice('/api/edges/'.length));
      sendJson(res, 200, getEdgeExplanation(ctx.manifestPath, edgeId));
      return true;
    }

    if (method === 'POST' && pathname === '/api/query/impact') {
      const body = await readJsonBody<{ symbol_id: string; max_depth?: number; min_score?: number }>(req);
      sendJson(
        res,
        200,
        runQueryImpact({
          manifestPath: ctx.manifestPath,
          symbol: body.symbol_id,
          maxDepth: body.max_depth,
          minScore: body.min_score,
        }),
      );
      return true;
    }

    if (method === 'POST' && pathname === '/api/query/blast') {
      const body = await readJsonBody<{ node_id: string; max_depth?: number; min_score?: number }>(req);
      sendJson(
        res,
        200,
        runQueryBlast({
          manifestPath: ctx.manifestPath,
          node: body.node_id,
          maxDepth: body.max_depth,
          minScore: body.min_score,
        }),
      );
      return true;
    }

    if (method === 'POST' && pathname === '/api/query/path') {
      const body = await readJsonBody<{ from_service: string; to_service: string }>(req);
      sendJson(
        res,
        200,
        runQueryPath({
          manifestPath: ctx.manifestPath,
          from: body.from_service,
          to: body.to_service,
        }),
      );
      return true;
    }

    if (method === 'GET' && pathname === '/api/query/shared') {
      sendJson(
        res,
        200,
        runQueryShared({
          manifestPath: ctx.manifestPath,
          resource: urlObj.searchParams.get('resource') ?? undefined,
        }),
      );
      return true;
    }

    if (method === 'GET' && pathname === '/api/query/context') {
      sendJson(
        res,
        200,
        runQueryContext({
          manifestPath: ctx.manifestPath,
          query: urlObj.searchParams.get('q') ?? '',
        }),
      );
      return true;
    }

    if (method === 'GET' && pathname.startsWith('/api/profile/')) {
      const repoId = decodeURIComponent(pathname.slice('/api/profile/'.length));
      if (!repoId.includes('/')) {
        sendJson(res, 200, await runProfileShow({ manifestPath: ctx.manifestPath, repoId }));
        return true;
      }
    }

    if (method === 'POST' && pathname.startsWith('/api/profile/')) {
      const rest = pathname.slice('/api/profile/'.length);
      const [repoIdRaw, action] = rest.split('/');
      const repoId = decodeURIComponent(repoIdRaw ?? '');
      if (repoId && action === 'refresh') {
        sendJson(res, 200, await runProfileRefresh({ manifestPath: ctx.manifestPath, repoId }));
        return true;
      }
      if (repoId && action === 'confirm') {
        sendJson(res, 200, await runProfileConfirm({ manifestPath: ctx.manifestPath, repoId }));
        return true;
      }
    }

    if (method === 'GET' && pathname === '/api/sync-log') {
      const limit = parseSyncLogLimit(urlObj);
      const lines = readLastSyncLogLines(ctx.manifestPath, limit);
      sendJson(res, 200, { lines, limit, count: lines.length });
      return true;
    }

    sendJson(res, 404, { error: 'Not Found', path: pathname });
    return true;
  } catch (error) {
    sendApiError(res, error);
    return true;
  }
}

export async function startServer(
  ctx: ServerContext,
): Promise<{ url: string; close: () => void }> {
  const server = http.createServer(async (req, res) => {
    const method = req.method ?? 'GET';
    const host = req.headers.host ?? '127.0.0.1';
    const urlObj = new URL(req.url ?? '/', `http://${host}`);

    if (method === 'OPTIONS') {
      sendNoContent(res);
      return;
    }

    const handledApi = await handleApiRequest(ctx, req, res, urlObj);
    if (handledApi) {
      return;
    }

    if (method !== 'GET' && method !== 'HEAD') {
      sendText(res, 405, 'Method Not Allowed');
      return;
    }

    const staticResult = serveStatic(ctx.webRoot, urlObj.pathname);
    res.writeHead(staticResult.status, staticResult.headers);
    if (method === 'HEAD') {
      res.end();
      return;
    }
    res.end(staticResult.body ?? Buffer.alloc(0));
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(ctx.port, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });

  const address = server.address() as AddressInfo;
  const url = `http://127.0.0.1:${address.port}`;

  return {
    url,
    close: () => {
      server.close();
    },
  };
}
