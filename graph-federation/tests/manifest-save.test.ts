// tests/manifest-save.test.ts
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { parse } from 'yaml';
import { saveManifest } from '../src/manifest/save.js';
import { loadManifest } from '../src/manifest/load.js';

describe('saveManifest', () => {
  let tmpDir: string;

  afterEach(() => {
    if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('writes manifest atomically and reloads', () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-save-'));
    const manifestPath = path.join(tmpDir, 'manifest.yaml');
    fs.writeFileSync(
      manifestPath,
      `version: 1\norg: test\nroot: .\nrepos:\n  - id: svc-a\n    path: svc-a\n    kind: backend\n    languages: [python]\n`,
    );

    saveManifest(manifestPath, {
      version: 1,
      org: 'test-updated',
      root: '.',
      strict_profile: false,
      env_map: { API_URL: 'svc-a' },
      repos: [
        { id: 'svc-a', path: 'svc-a', kind: 'backend', languages: ['python'], codegraph: true },
        { id: 'svc-b', path: 'svc-b', kind: 'backend', languages: ['java'], codegraph: true },
      ],
    });

    const raw = parse(fs.readFileSync(manifestPath, 'utf8')) as { org: string; repos: unknown[] };
    expect(raw.org).toBe('test-updated');
    expect(raw.repos).toHaveLength(2);

    const loaded = loadManifest(manifestPath);
    expect(loaded.org).toBe('test-updated');
    expect(loaded.env_map.API_URL).toBe('svc-a');
  });
});
