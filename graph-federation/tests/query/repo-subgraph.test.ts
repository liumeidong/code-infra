import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';
import { runInit } from '../../src/cli/commands/init.js';
import { runSync } from '../../src/cli/commands/sync.js';
import { federationRepoSubgraphFromDbPath } from '../../src/query/repo-subgraph.js';
import { getFederationDir } from '../../src/cli/commands/init.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE_ROOT = path.join(__dirname, '../../fixtures/polyrepo-mini');

describe('federationRepoSubgraphFromDbPath', () => {
  let tmpDir: string;
  let manifestPath: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-sub-'));
    fs.cpSync(FIXTURE_ROOT, tmpDir, { recursive: true });
    manifestPath = path.join(tmpDir, 'manifest.yaml');
    runInit({ manifestPath });
    await runSync({ manifestPath });
  });

  afterEach(() => {
    if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('returns L1/L2 nodes for a repo', () => {
    const dbPath = path.join(getFederationDir(manifestPath), 'federation.db');
    const result = federationRepoSubgraphFromDbPath(dbPath, 'order-service');
    expect(result.nodes.length).toBeGreaterThan(0);
    expect(result.nodes.every((n) => n.id.startsWith('order-service::'))).toBe(true);
  });

  it('returns empty with reason when repo unknown', () => {
    const dbPath = path.join(getFederationDir(manifestPath), 'federation.db');
    const result = federationRepoSubgraphFromDbPath(dbPath, 'missing');
    expect(result.nodes).toHaveLength(0);
    expect(result.reason).toBe('repo_not_found');
  });
});
