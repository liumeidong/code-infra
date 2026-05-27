import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';
import Database from 'better-sqlite3';
import { runInit } from '../../src/cli/commands/init.js';
import { runSync } from '../../src/cli/commands/sync.js';
import {
  handleFederationStatus,
  handleFederationImpact,
  handleFederationBlast,
  handleFederationPath,
  handleFederationShared,
  handleFederationContext,
  handleFederationExplain,
  resolveManifestPath,
} from '../../src/mcp/tools.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE_ROOT = path.join(__dirname, '../../fixtures/polyrepo-mini');

const REFUND_SYMBOL = 'order-service::symbol:src/payment_client.py:refund_order';
const CANCEL_ROUTE = 'order-service::route:POST:/api/v1/orders/:id/cancel';

async function seedSyncedDb(): Promise<{ tmpDir: string; manifestPath: string }> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-mcp-'));
  fs.cpSync(FIXTURE_ROOT, tmpDir, { recursive: true });
  const manifestPath = path.join(tmpDir, 'manifest.yaml');
  runInit({ manifestPath });
  await runSync({ manifestPath });
  return { tmpDir, manifestPath };
}

describe('MCP tool handlers', () => {
  let tmpDir: string;
  let manifestPath: string;
  let previousManifestEnv: string | undefined;

  beforeEach(async () => {
    previousManifestEnv = process.env.GRAPH_FEDERATION_MANIFEST;
    const seeded = await seedSyncedDb();
    tmpDir = seeded.tmpDir;
    manifestPath = seeded.manifestPath;
    process.env.GRAPH_FEDERATION_MANIFEST = manifestPath;
  });

  afterEach(() => {
    if (previousManifestEnv === undefined) {
      delete process.env.GRAPH_FEDERATION_MANIFEST;
    } else {
      process.env.GRAPH_FEDERATION_MANIFEST = previousManifestEnv;
    }
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('resolveManifestPath reads GRAPH_FEDERATION_MANIFEST', () => {
    expect(resolveManifestPath()).toBe(manifestPath);
  });

  it('handleFederationStatus reports ready federation', () => {
    const status = handleFederationStatus(manifestPath);
    expect(status).toEqual(
      expect.objectContaining({
        ready: true,
        repos: 4,
      }),
    );
  });

  it('handleFederationImpact maps symbol to cross-service routes', () => {
    const result = handleFederationImpact(manifestPath, { symbol_id: REFUND_SYMBOL });
    expect(result.root.id).toBe(REFUND_SYMBOL);
    expect(result.affected.routes.some((route) => route.includes('refund'))).toBe(true);
  });

  it('handleFederationBlast expands from http route', () => {
    const result = handleFederationBlast(manifestPath, { node_id: CANCEL_ROUTE });
    expect(result.root.id).toBe(CANCEL_ROUTE);
    expect(result.affected.services.length).toBeGreaterThan(0);
  });

  it('handleFederationPath finds path between services', () => {
    const result = handleFederationPath(manifestPath, {
      from_service: 'order-service',
      to_service: 'payment-service',
    });
    expect(result.found).toBe(true);
    expect(result.path.at(-1)).toBe('payment-service::svc:payment-service');
  });

  it('handleFederationShared returns shared resource groups', () => {
    const result = handleFederationShared(manifestPath);
    expect(Array.isArray(result)).toBe(true);
  });

  it('handleFederationContext matches nodes by query', () => {
    const result = handleFederationContext(manifestPath, { query: 'refund' });
    expect(result.matches.length).toBeGreaterThan(0);
    expect(result.matches.some((match) => match.node.id.includes('refund'))).toBe(true);
  });

  it('handleFederationExplain returns edge with evidence', () => {
    const dbPath = path.join(tmpDir, '.graph-federation', 'federation.db');
    const db = new Database(dbPath, { readonly: true });
    const row = db
      .prepare(
        `SELECT id FROM edges
         WHERE type = 'http_calls'
           AND src LIKE 'order-service::client:%'
           AND dst LIKE 'payment-service::route:%'`,
      )
      .get() as { id: string } | undefined;
    db.close();

    expect(row).toBeDefined();

    const result = handleFederationExplain(manifestPath, { edge_id: row!.id });
    expect(result.found).toBe(true);
    if (result.found) {
      expect(result.edge.id).toBe(row!.id);
      expect(Array.isArray(result.edge.evidence)).toBe(true);
    }
  });

  it('handleFederationExplain returns not found for unknown edge', () => {
    const result = handleFederationExplain(manifestPath, { edge_id: 'missing::edge' });
    expect(result).toEqual({ found: false, edge_id: 'missing::edge' });
  });
});
