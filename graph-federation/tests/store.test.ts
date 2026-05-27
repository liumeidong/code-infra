import { describe, it, expect } from 'vitest';
import { openFederationDb } from '../src/db/store.js';
import fs from 'fs';
import path from 'path';
import os from 'os';

describe('store', () => {
  it('upserts node and edge', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-'));
    const db = openFederationDb(path.join(tmp, 'federation.db'));
    db.upsertNode({ id: 'order-service::svc:order-service', type: 'service', repoId: 'order-service', layer: 'meta', props: {} });
    db.upsertEdge({
      id: 'e1', type: 'http_calls', src: 'order-service::client:refund', dst: 'payment-service::route:POST:/api/v1/refund',
      confidence: 'inferred', source: 'static-py', evidence: ['client.py:10'], score: 0.8,
    });
    const edge = db.getEdge('e1');
    expect(edge?.confidence).toBe('inferred');
    db.close();
  });
});
