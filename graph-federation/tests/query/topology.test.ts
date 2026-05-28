import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';
import { runInit } from '../../src/cli/commands/init.js';
import { runSync } from '../../src/cli/commands/sync.js';
import { federationTopologyFromDbPath } from '../../src/query/topology.js';
import { getFederationDir } from '../../src/cli/commands/init.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE_ROOT = path.join(__dirname, '../../fixtures/polyrepo-mini');

describe('federationTopologyFromDbPath', () => {
  let tmpDir: string;
  let manifestPath: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-topo-'));
    fs.cpSync(FIXTURE_ROOT, tmpDir, { recursive: true });
    manifestPath = path.join(tmpDir, 'manifest.yaml');
    runInit({ manifestPath });
    await runSync({ manifestPath });
  });

  afterEach(() => {
    if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('returns service-level nodes without symbols', () => {
    const dbPath = path.join(getFederationDir(manifestPath), 'federation.db');
    const result = federationTopologyFromDbPath(dbPath);
    expect(result.nodes.length).toBeGreaterThan(0);
    expect(result.nodes.some((n) => n.type === 'service')).toBe(true);
    expect(result.nodes.some((n) => n.type === 'symbol')).toBe(false);
    expect(result.stats.ambiguousEdges).toBeGreaterThanOrEqual(0);
  });
});
