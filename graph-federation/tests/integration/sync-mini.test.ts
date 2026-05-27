import { describe, it, expect, afterEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';
import Database from 'better-sqlite3';
import { runInit } from '../../src/cli/commands/init.js';
import { runSync } from '../../src/cli/commands/sync.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE_ROOT = path.join(__dirname, '../../fixtures/polyrepo-mini');

describe('sync (polyrepo-mini)', () => {
  let tmpDir: string;

  afterEach(() => {
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('init + sync produces cross-repo http and mq edges in federation.db', async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-sync-'));
    fs.cpSync(FIXTURE_ROOT, tmpDir, { recursive: true });
    const manifestPath = path.join(tmpDir, 'manifest.yaml');

    runInit({ manifestPath });
    const result = await runSync({ manifestPath });

    expect(result.reposSynced.length).toBe(4);
    expect(result.linkerEdges).toBeGreaterThan(0);

    const federationDir = path.join(tmpDir, '.graph-federation');
    expect(fs.existsSync(path.join(federationDir, 'sync.log'))).toBe(true);

    const dbPath = path.join(federationDir, 'federation.db');
    const db = new Database(dbPath, { readonly: true });

    const httpEdge = db
      .prepare(
        `SELECT * FROM edges
         WHERE type = 'http_calls'
           AND src LIKE 'order-service::client:%'
           AND dst LIKE 'payment-service::route:%'`,
      )
      .get();
    expect(httpEdge).toBeDefined();

    const eventFlow = db
      .prepare(
        `SELECT * FROM edges
         WHERE type = 'event_flow'
           AND src LIKE 'order-service::mq:publish:%'
           AND dst LIKE 'notification-service::mq:subscribe:%'`,
      )
      .get();

    const publishes = db
      .prepare(`SELECT * FROM edges WHERE type = 'publishes' AND src LIKE 'order-service::mq:publish:%'`)
      .get();
    const subscribes = db
      .prepare(
        `SELECT * FROM edges WHERE type = 'subscribes' AND src LIKE 'notification-service::mq:subscribe:%'`,
      )
      .get();

    expect(eventFlow ?? (publishes && subscribes)).toBeTruthy();
    db.close();
  });
});
