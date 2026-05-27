import { describe, it, expect } from 'vitest';
import { loadManifest } from '../src/manifest/load.js';

describe('manifest', () => {
  it('loads repos with resolved absolute paths', () => {
    const m = loadManifest('fixtures/polyrepo-mini/manifest.yaml');
    expect(m.repos).toHaveLength(4);
    expect(m.repos[0].absolutePath).toContain('order-service');
  });
});
