import { describe, it, expect, afterEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import Database from 'better-sqlite3';
import { runInit } from '../../src/cli/commands/init.js';
import { runStatus } from '../../src/cli/commands/status.js';

const FIXTURE_MANIFEST = path.join('fixtures', 'polyrepo-mini', 'manifest.yaml');

describe('init (polyrepo-mini)', () => {
  let tmpDir: string;

  afterEach(() => {
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('creates federation workspace with 4 service nodes', () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-init-'));
    const manifestPath = path.join(tmpDir, 'manifest.yaml');
    const fixtureContent = fs.readFileSync(FIXTURE_MANIFEST, 'utf8');
    fs.writeFileSync(manifestPath, fixtureContent);

    const result = runInit({ manifestPath });
    const federationDir = path.join(tmpDir, '.graph-federation');
    const dbPath = path.join(federationDir, 'federation.db');

    expect(fs.existsSync(dbPath)).toBe(true);
    expect(fs.existsSync(path.join(federationDir, 'staging'))).toBe(true);
    expect(fs.existsSync(path.join(federationDir, 'l3-cache'))).toBe(true);
    expect(fs.existsSync(path.join(federationDir, 'meta.json'))).toBe(true);

    const db = new Database(dbPath, { readonly: true });
    const count = db.prepare("SELECT COUNT(*) as c FROM nodes WHERE type = 'service'").get() as {
      c: number;
    };
    db.close();

    expect(count.c).toBe(4);
    expect(result.reposInitialized).toBe(4);

    const status = runStatus({ manifestPath });
    expect(status).toEqual({
      ready: true,
      repos: 4,
      initializedAt: result.initializedAt,
    });
  });

  it('init --repo only adds missing service node', () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-init-repo-'));
    const manifestPath = path.join(tmpDir, 'manifest.yaml');
    fs.writeFileSync(manifestPath, fs.readFileSync(FIXTURE_MANIFEST, 'utf8'));

    runInit({ manifestPath, repoId: 'order-service' });

    const dbPath = path.join(tmpDir, '.graph-federation', 'federation.db');
    let db = new Database(dbPath, { readonly: true });
    expect(
      (db.prepare("SELECT COUNT(*) as c FROM nodes WHERE type = 'service'").get() as { c: number }).c,
    ).toBe(1);
    db.close();

    runInit({ manifestPath, repoId: 'order-service' });
    runInit({ manifestPath, repoId: 'payment-service' });

    db = new Database(dbPath, { readonly: true });
    expect(
      (db.prepare("SELECT COUNT(*) as c FROM nodes WHERE type = 'service'").get() as { c: number }).c,
    ).toBe(2);
    db.close();
  });
});
