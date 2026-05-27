import { describe, it, expect } from 'vitest';
import path from 'path';
import { fileURLToPath } from 'url';
import { configEnvExtractor } from '../../src/extractors/config/index.js';
import { getExtractor } from '../../src/extractors/registry.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixturesRoot = path.join(__dirname, '../../fixtures/snippets');
const repoId = 'order-service';
const svcId = `${repoId}::svc:${repoId}`;

describe('config-env extractor', () => {
  it('is registered in the extractor registry', () => {
    expect(getExtractor('config-env')).toBe(configEnvExtractor);
  });

  it('extracts db, cache, index, and bucket nodes from .env.example', async () => {
    const result = await configEnvExtractor.extract(repoId, fixturesRoot, {});

    const db = result.nodes.find((n) => n.type === 'db' && n.props.key === 'DATABASE_URL');
    expect(db).toBeDefined();
    expect(db!.layer).toBe('L0');
    expect(db!.id).toMatch(/^order-service::db:/);
    expect(db!.props.value).toContain('postgresql');

    expect(result.nodes.some((n) => n.type === 'cache' && n.props.key === 'REDIS_URL')).toBe(
      true,
    );
    expect(result.nodes.some((n) => n.type === 'db' && n.props.key === 'MONGODB_URI')).toBe(
      true,
    );
    expect(
      result.nodes.some((n) => n.type === 'index' && n.props.key === 'ELASTICSEARCH_URL'),
    ).toBe(true);
    expect(
      result.nodes.some((n) => n.type === 'bucket' && n.props.key === 'AWS_S3_BUCKET'),
    ).toBe(true);
  });

  it('extracts spring resources from application.yml', async () => {
    const result = await configEnvExtractor.extract(repoId, fixturesRoot, {});

    const springDb = result.nodes.find(
      (n) => n.type === 'db' && n.props.key === 'spring.datasource.url',
    );
    expect(springDb).toBeDefined();
    expect(springDb!.props.value).toContain('jdbc:postgresql');

    const springCache = result.nodes.find(
      (n) => n.type === 'cache' && n.props.key === 'spring.redis.host',
    );
    expect(springCache).toBeDefined();
    expect(springCache!.props.value).toBe('redis:6379');

    const springIndex = result.nodes.find(
      (n) => n.type === 'index' && n.props.key === 'spring.elasticsearch.uris',
    );
    expect(springIndex).toBeDefined();
  });

  it('extracts environment entries from docker-compose.yml', async () => {
    const result = await configEnvExtractor.extract(repoId, fixturesRoot, {});

    const composeDb = result.nodes.find(
      (n) =>
        n.type === 'db' &&
        n.props.key === 'DATABASE_URL' &&
        n.props.file === 'docker-compose.yml',
    );
    expect(composeDb).toBeDefined();

    const composeMongo = result.nodes.find(
      (n) =>
        n.type === 'db' &&
        n.props.key === 'MONGODB_URI' &&
        n.props.file === 'docker-compose.yml',
    );
    expect(composeMongo).toBeDefined();
  });

  it('emits writes edges from service to db resources by default', async () => {
    const result = await configEnvExtractor.extract(repoId, fixturesRoot, {});

    const dbNodes = result.nodes.filter((n) => n.type === 'db');
    expect(dbNodes.length).toBeGreaterThan(0);

    for (const dbNode of dbNodes) {
      const edge = result.edges.find(
        (e) => e.type === 'writes' && e.src === svcId && e.dst === dbNode.id,
      );
      expect(edge).toBeDefined();
      expect(edge!.confidence).toBe('extracted');
      expect(edge!.source).toBe('static-config');
    }
  });

  it('emits reads edges from service to cache and index resources', async () => {
    const result = await configEnvExtractor.extract(repoId, fixturesRoot, {});

    for (const node of result.nodes.filter((n) => n.type === 'cache' || n.type === 'index')) {
      const edge = result.edges.find(
        (e) => e.type === 'reads' && e.src === svcId && e.dst === node.id,
      );
      expect(edge).toBeDefined();
    }
  });

  it('emits writes edges from service to bucket resources', async () => {
    const result = await configEnvExtractor.extract(repoId, fixturesRoot, {});

    const bucket = result.nodes.find((n) => n.type === 'bucket');
    expect(bucket).toBeDefined();

    const edge = result.edges.find(
      (e) => e.type === 'writes' && e.src === svcId && e.dst === bucket!.id,
    );
    expect(edge).toBeDefined();
  });

  it('respects profile.extractors.enabled filter', async () => {
    const result = await configEnvExtractor.extract(repoId, fixturesRoot, {
      extractors: { enabled: ['other-plugin'] },
    });
    expect(result.nodes).toHaveLength(0);
    expect(result.edges).toHaveLength(0);
  });
});
