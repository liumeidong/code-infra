import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';
import { typescriptNestExtractor } from '../../src/extractors/typescript/index.js';
import { getExtractor } from '../../src/extractors/registry.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixturesRoot = path.join(__dirname, '../../fixtures/snippets');

describe('typescript-nest extractor', () => {
  it('extracts POST route with controller prefix and normalized path', async () => {
    const result = await typescriptNestExtractor.extract('order-service', fixturesRoot, {});

    const route = result.nodes.find(
      (n) => n.type === 'http_route' && n.props.method === 'POST',
    );
    expect(route).toBeDefined();
    expect(route!.props.path).toBe('/api/v1/orders/:id/cancel');
    expect(route!.id).toBe('order-service::route:POST:/api/v1/orders/:id/cancel');
    expect(route!.layer).toBe('L2');
    expect(route!.repoId).toBe('order-service');
  });

  it('extracts axios and fetch client nodes with normalized paths', async () => {
    const result = await typescriptNestExtractor.extract('order-service', fixturesRoot, {});

    const refundClient = result.nodes.find(
      (n) =>
        n.type === 'http_client' &&
        n.props.method === 'POST' &&
        n.props.path === '/api/v1/refund',
    );
    expect(refundClient).toBeDefined();
    expect(refundClient!.id).toBe('order-service::client:POST:/api/v1/refund');

    const cancelClient = result.nodes.find(
      (n) =>
        n.type === 'http_client' &&
        n.props.method === 'POST' &&
        n.props.path === '/api/v1/orders/:id/cancel',
    );
    expect(cancelClient).toBeDefined();

    const healthClient = result.nodes.find(
      (n) =>
        n.type === 'http_client' &&
        n.props.method === 'GET' &&
        n.props.path === '/api/v1/health',
    );
    expect(healthClient).toBeDefined();
  });

  it('skips node_modules directories', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-extract-'));
    try {
      fs.mkdirSync(path.join(tmpRoot, 'node_modules'), { recursive: true });
      fs.writeFileSync(
        path.join(tmpRoot, 'node_modules', 'ignored.ts'),
        "@Controller('x')\nexport class X { @Get() m() {} }",
      );
      fs.writeFileSync(
        path.join(tmpRoot, 'real.ts'),
        "@Controller('api/v1/visible')\nexport class V { @Get() m() {} }",
      );

      const result = await typescriptNestExtractor.extract('tmp-repo', tmpRoot, {});
      expect(result.nodes).toHaveLength(1);
      expect(result.nodes[0].props.path).toBe('/api/v1/visible');
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('respects profile.extractors.enabled filter', async () => {
    const result = await typescriptNestExtractor.extract('order-service', fixturesRoot, {
      extractors: { enabled: ['other-plugin'] },
    });
    expect(result.nodes).toHaveLength(0);
  });

  it('is registered in the extractor registry', () => {
    const plugin = getExtractor('typescript-nest');
    expect(plugin).toBeDefined();
    expect(plugin!.languages).toEqual(['typescript', 'javascript']);
  });
});
