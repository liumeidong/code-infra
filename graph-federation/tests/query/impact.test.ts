import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';
import { runInit } from '../../src/cli/commands/init.js';
import { runSync } from '../../src/cli/commands/sync.js';
import { openQueryDb } from '../../src/query/shared.js';
import { federationImpact } from '../../src/query/impact.js';
import { federationBlast } from '../../src/query/blast.js';
import { federationPath } from '../../src/query/path.js';
import { federationShared } from '../../src/query/shared.js';
import { federationContext } from '../../src/query/context.js';
import { openFederationDb } from '../../src/db/store.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE_ROOT = path.join(__dirname, '../../fixtures/polyrepo-mini');

const REFUND_SYMBOL = 'order-service::symbol:src/payment_client.py:refund_order';
const CANCEL_ROUTE = 'order-service::route:POST:/api/v1/orders/:id/cancel';
const REFUND_CLIENT = 'order-service::client:POST:/api/v1/refund';
const PAYMENT_REFUND_ROUTE = 'payment-service::route:POST:/api/v1/refund';
const ORDER_PUBLISHER = 'order-service::mq:publish:order.cancelled';

async function seedSyncedDb(): Promise<{ tmpDir: string; dbPath: string; manifestPath: string }> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-query-'));
  fs.cpSync(FIXTURE_ROOT, tmpDir, { recursive: true });
  const manifestPath = path.join(tmpDir, 'manifest.yaml');
  runInit({ manifestPath });
  await runSync({ manifestPath });
  return {
    tmpDir,
    dbPath: path.join(tmpDir, '.graph-federation', 'federation.db'),
    manifestPath,
  };
}

describe('federation query layer (polyrepo-mini)', () => {
  let tmpDir: string;
  let dbPath: string;

  beforeEach(async () => {
    const seeded = await seedSyncedDb();
    tmpDir = seeded.tmpDir;
    dbPath = seeded.dbPath;
  });

  afterEach(() => {
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('federation_impact maps symbol to route and cross-service http edges', () => {
    const db = openQueryDb(dbPath);
    try {
      const result = federationImpact(db, REFUND_SYMBOL);

      expect(result.root.id).toBe(REFUND_SYMBOL);
      expect(result.affected.routes).toContain(REFUND_CLIENT);
      expect(result.affected.routes).toContain(PAYMENT_REFUND_ROUTE);
      expect(result.affected.services).toEqual(
        expect.arrayContaining([
          'order-service::svc:order-service',
          'payment-service::svc:payment-service',
        ]),
      );
    } finally {
      db.close();
    }
  });

  it('federation_impact maps handler symbol to defined route', () => {
    const cancelSymbol = 'order-service::symbol:src/api.py:cancel_order';
    const db = openQueryDb(dbPath);
    try {
      const result = federationImpact(db, cancelSymbol);
      expect(result.affected.routes).toContain(CANCEL_ROUTE);
    } finally {
      db.close();
    }
  });

  it('federation_impact follows intra-repo calls before federation expansion', () => {
    const cancelSymbol = 'order-service::symbol:src/api.py:cancel_order';
    const writeDb = openFederationDb(dbPath);
    writeDb.upsertEdge({
      id: 'order-service::calls:cancel->refund',
      type: 'calls',
      src: cancelSymbol,
      dst: REFUND_SYMBOL,
      confidence: 'extracted',
      source: 'test',
      evidence: ['src/api.py:1'],
      score: 1,
      repoId: 'order-service',
    });
    writeDb.close();

    const readDb = openQueryDb(dbPath);
    try {
      const result = federationImpact(readDb, cancelSymbol);
      expect(result.affected.routes).toContain(REFUND_CLIENT);
      expect(result.affected.routes).toContain(PAYMENT_REFUND_ROUTE);
    } finally {
      readDb.close();
    }
  });

  it('federation_blast expands from http_route to dependent clients', () => {
    const db = openQueryDb(dbPath);
    try {
      const result = federationBlast(db, PAYMENT_REFUND_ROUTE);

      expect(result.root.id).toBe(PAYMENT_REFUND_ROUTE);
      expect(result.affected.routes).toContain(REFUND_CLIENT);
      expect(result.affected.services).toContain('order-service::svc:order-service');
    } finally {
      db.close();
    }
  });

  it('federation_blast expands from mq publisher across event_flow', () => {
    const db = openQueryDb(dbPath);
    try {
      const result = federationBlast(db, ORDER_PUBLISHER);

      expect(result.affected.topics).toContain('order.cancelled');
      expect(result.affected.services).toContain('notification-service::svc:notification-service');
    } finally {
      db.close();
    }
  });

  it('federation_path finds shortest path between order and payment services', () => {
    const db = openQueryDb(dbPath);
    try {
      const result = federationPath(db, 'order-service', 'payment-service');

      expect(result.found).toBe(true);
      expect(result.path.some((nodeId) => nodeId.includes('client:POST:/api/v1/refund'))).toBe(
        true,
      );
      expect(result.path.some((nodeId) => nodeId.includes('route:POST:/api/v1/refund'))).toBe(
        true,
      );
      expect(result.path.at(-1)).toBe('payment-service::svc:payment-service');
    } finally {
      db.close();
    }
  });

  it('federation_shared uses findSharedResources over db graph', () => {
    const readDb = openQueryDb(dbPath);
    try {
      const baseline = federationShared(readDb);
      expect(Array.isArray(baseline)).toBe(true);
    } finally {
      readDb.close();
    }

    const writeDb = openFederationDb(dbPath);
    writeDb.upsertNode({
      id: 'shared::db:orders',
      type: 'db',
      repoId: null,
      layer: 'L0',
      props: { key: 'DATABASE_URL' },
    });
    writeDb.upsertEdge({
      id: 'order-service::writes:svc->shared-db',
      type: 'writes',
      src: 'order-service::svc:order-service',
      dst: 'shared::db:orders',
      confidence: 'extracted',
      source: 'test',
      evidence: [],
      score: 0.9,
      repoId: 'order-service',
    });
    writeDb.upsertEdge({
      id: 'payment-service::writes:svc->shared-db',
      type: 'writes',
      src: 'payment-service::svc:payment-service',
      dst: 'shared::db:orders',
      confidence: 'extracted',
      source: 'test',
      evidence: [],
      score: 0.9,
      repoId: 'payment-service',
    });
    writeDb.close();

    const verifyDb = openQueryDb(dbPath);
    try {
      const groups = federationShared(verifyDb);
      expect(groups).toEqual([
        {
          resourceId: 'shared::db:orders',
          resourceType: 'db',
          repoIds: ['order-service', 'payment-service'],
        },
      ]);
    } finally {
      verifyDb.close();
    }
  });

  it('federation_context matches nodes by text query', () => {
    const db = openQueryDb(dbPath);
    try {
      const result = federationContext(db, 'refund');

      expect(result.matches.length).toBeGreaterThan(0);
      expect(result.matches.some((match) => match.node.id.includes('refund'))).toBe(true);
      expect(result.edges.some((edge) => edge.type === 'http_calls')).toBe(true);
    } finally {
      db.close();
    }
  });
});
