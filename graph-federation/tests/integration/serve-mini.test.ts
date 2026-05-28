import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';
import { runInit } from '../../src/cli/commands/init.js';
import { runSync } from '../../src/cli/commands/sync.js';
import { startServer } from '../../src/server/routes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE_ROOT = path.join(__dirname, '../../fixtures/polyrepo-mini');

describe('serve API', () => {
  let tmpDir: string;
  let manifestPath: string;
  let close: (() => void) | undefined;
  let baseUrl: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-serve-'));
    fs.cpSync(FIXTURE_ROOT, tmpDir, { recursive: true });
    manifestPath = path.join(tmpDir, 'manifest.yaml');
    runInit({ manifestPath });
    await runSync({ manifestPath });
    const started = await startServer({
      manifestPath,
      webRoot: path.join(__dirname, '../../dist/web'),
      port: 0,
    });
    close = started.close;
    baseUrl = started.url;
  });

  afterEach(() => {
    close?.();
    if (tmpDir) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('GET /api/meta returns org', async () => {
    const res = await fetch(`${baseUrl}/api/meta`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { org: string; ready: boolean };
    expect(body.org).toBe('mini');
    expect(body.ready).toBe(true);
  });

  it('GET /api/graph/topology returns nodes', async () => {
    const res = await fetch(`${baseUrl}/api/graph/topology`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { nodes: unknown[] };
    expect(body.nodes.length).toBeGreaterThan(0);
  });
});
