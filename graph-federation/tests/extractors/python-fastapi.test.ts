import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';
import { pythonFastapiExtractor } from '../../src/extractors/python/index.js';
import { writeExtractedStaging } from '../../src/aggregator/staging.js';
import type { ExtractResult } from '../../src/extractors/types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixturesRoot = path.join(__dirname, '../../fixtures/snippets');

describe('python-fastapi extractor', () => {
  it('extracts POST route with normalized path from fastapi snippet', async () => {
    const result = await pythonFastapiExtractor.extract('order-service', fixturesRoot, {});

    const route = result.nodes.find(
      (n) => n.type === 'http_route' && n.props.method === 'POST',
    );
    expect(route).toBeDefined();
    expect(route!.props.path).toBe('/api/v1/orders/:id/cancel');
    expect(route!.id).toBe('order-service::route:POST:/api/v1/orders/:id/cancel');
    expect(route!.layer).toBe('L2');
    expect(route!.repoId).toBe('order-service');
  });

  it('extracts httpx client nodes with normalized paths', async () => {
    const result = await pythonFastapiExtractor.extract('order-service', fixturesRoot, {});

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
  });

  it('skips venv and __pycache__ directories', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'py-extract-'));
    try {
      fs.mkdirSync(path.join(tmpRoot, '__pycache__'), { recursive: true });
      fs.writeFileSync(
        path.join(tmpRoot, '__pycache__', 'ignored.py'),
        '@router.get("/should-not-appear")',
      );
      fs.writeFileSync(
        path.join(tmpRoot, 'real.py'),
        '@app.get("/api/v1/visible")',
      );

      const result = await pythonFastapiExtractor.extract('tmp-repo', tmpRoot, {});
      expect(result.nodes).toHaveLength(1);
      expect(result.nodes[0].props.path).toBe('/api/v1/visible');
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('respects profile.extractors.enabled filter', async () => {
    const result = await pythonFastapiExtractor.extract('order-service', fixturesRoot, {
      extractors: { enabled: ['other-plugin'] },
    });
    expect(result.nodes).toHaveLength(0);
  });

  it('extracts kafka producer.send topic publishers', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'py-kafka-'));
    try {
      fs.writeFileSync(
        path.join(tmpRoot, 'events.py'),
        'producer.send("order.cancelled")\n',
      );

      const result = await pythonFastapiExtractor.extract('order-service', tmpRoot, {});
      const publisher = result.nodes.find((n) => n.type === 'mq_publisher');
      expect(publisher).toBeDefined();
      expect(publisher!.props.topic).toBe('order.cancelled');
      expect(publisher!.id).toBe('order-service::mq:publish:order.cancelled');
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('composes full path from APIRouter prefix and include_router mounts', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'py-nested-'));
    try {
      fs.mkdirSync(path.join(tmpRoot, 'api', 'v1'), { recursive: true });
      fs.writeFileSync(
        path.join(tmpRoot, 'api', 'v1', 'agent_kb.py'),
        `from fastapi import APIRouter

router = APIRouter(prefix='/agent_kb')

@router.post('/tasks/create_knowledge')
async def create_knowledge():
    pass
`,
      );
      fs.writeFileSync(
        path.join(tmpRoot, 'api', 'v1', '__init__.py'),
        `from api.v1.agent_kb import router as agent_kb_router`,
      );
      fs.writeFileSync(
        path.join(tmpRoot, 'api', 'router.py'),
        `from fastapi import APIRouter
from api.v1 import (agent_kb_router)

router = APIRouter(prefix='/api/v1')
router.include_router(agent_kb_router)
`,
      );

      const result = await pythonFastapiExtractor.extract('bisheng-like', tmpRoot, {});
      const route = result.nodes.find(
        (n) =>
          n.type === 'http_route' &&
          n.props.method === 'POST' &&
          n.props.path === '/api/v1/agent_kb/tasks/create_knowledge',
      );
      expect(route).toBeDefined();
      expect(route!.id).toBe(
        'bisheng-like::route:POST:/api/v1/agent_kb/tasks/create_knowledge',
      );
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('extracts @kafka_listener topic subscribers', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'py-kafka-'));
    try {
      fs.writeFileSync(
        path.join(tmpRoot, 'handlers.py'),
        '@kafka_listener("order.cancelled")\nasync def on_cancelled():\n    pass\n',
      );

      const result = await pythonFastapiExtractor.extract('notification-service', tmpRoot, {});
      const subscriber = result.nodes.find((n) => n.type === 'mq_subscriber');
      expect(subscriber).toBeDefined();
      expect(subscriber!.props.topic).toBe('order.cancelled');
      expect(subscriber!.id).toBe('notification-service::mq:subscribe:order.cancelled');
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});

describe('writeExtractedStaging', () => {
  let tmpFederation: string;

  beforeEach(() => {
    tmpFederation = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-staging-'));
  });

  afterEach(() => {
    fs.rmSync(tmpFederation, { recursive: true, force: true });
  });

  it('writes staging/{repoId}/extracted.json', async () => {
    const result: ExtractResult = {
      nodes: [
        {
          id: 'demo::route:GET:/health',
          type: 'http_route',
          repoId: 'demo',
          layer: 'L2',
          props: { method: 'GET', path: '/health' },
        },
      ],
      edges: [],
      errors: [],
    };

    const outPath = await writeExtractedStaging('demo', tmpFederation, result);
    expect(outPath).toBe(path.join(tmpFederation, 'staging', 'demo', 'extracted.json'));
    expect(fs.existsSync(outPath)).toBe(true);

    const written = JSON.parse(fs.readFileSync(outPath, 'utf-8'));
    expect(written.nodes).toHaveLength(1);
    expect(written.errors).toEqual([]);
  });
});
