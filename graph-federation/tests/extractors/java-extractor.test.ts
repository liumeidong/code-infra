import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';
import { javaSpringExtractor } from '../../src/extractors/java/index.js';
import { getExtractor } from '../../src/extractors/registry.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixturesRoot = path.join(__dirname, '../../fixtures/snippets');

describe('java-spring extractor', () => {
  it('extracts POST route with RequestMapping prefix and normalized path', async () => {
    const result = await javaSpringExtractor.extract('order-service', fixturesRoot, {});

    const route = result.nodes.find(
      (n) => n.type === 'http_route' && n.props.method === 'POST',
    );
    expect(route).toBeDefined();
    expect(route!.props.path).toBe('/api/v1/orders/:id/cancel');
    expect(route!.id).toBe('order-service::route:POST:/api/v1/orders/:id/cancel');
    expect(route!.layer).toBe('L2');
    expect(route!.repoId).toBe('order-service');
  });

  it('extracts Feign client nodes with targetService from name attribute', async () => {
    const result = await javaSpringExtractor.extract('order-service', fixturesRoot, {});

    const refundClient = result.nodes.find(
      (n) =>
        n.type === 'http_client' &&
        n.props.method === 'POST' &&
        n.props.path === '/api/v1/refund',
    );
    expect(refundClient).toBeDefined();
    expect(refundClient!.id).toBe('order-service::client:POST:/api/v1/refund');
    expect(refundClient!.props.targetService).toBe('payment-service');
  });

  it('skips target and build directories', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'java-extract-'));
    try {
      fs.mkdirSync(path.join(tmpRoot, 'target'), { recursive: true });
      fs.writeFileSync(
        path.join(tmpRoot, 'target', 'Ignored.java'),
        '@RequestMapping("/should-not-appear")\npublic class X { @GetMapping("/x") void m() {} }',
      );
      fs.writeFileSync(
        path.join(tmpRoot, 'Real.java'),
        '@RequestMapping("/api/v1/visible")\npublic class V { @GetMapping() void m() {} }',
      );

      const result = await javaSpringExtractor.extract('tmp-repo', tmpRoot, {});
      expect(result.nodes).toHaveLength(1);
      expect(result.nodes[0].props.path).toBe('/api/v1/visible');
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('respects profile.extractors.enabled filter', async () => {
    const result = await javaSpringExtractor.extract('order-service', fixturesRoot, {
      extractors: { enabled: ['other-plugin'] },
    });
    expect(result.nodes).toHaveLength(0);
  });

  it('is registered in the extractor registry', () => {
    const plugin = getExtractor('java-spring');
    expect(plugin).toBeDefined();
    expect(plugin!.languages).toEqual(['java']);
  });
});
