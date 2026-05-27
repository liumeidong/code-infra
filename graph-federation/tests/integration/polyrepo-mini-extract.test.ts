import { describe, it, expect } from 'vitest';
import path from 'path';
import { fileURLToPath } from 'url';
import { loadManifest } from '../../src/manifest/load.js';
import { listExtractors } from '../../src/extractors/registry.js';
import type { ExtractResult } from '../../src/extractors/types.js';
import type { FederationNode } from '../../src/types/node.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MANIFEST_PATH = path.join(__dirname, '../../fixtures/polyrepo-mini/manifest.yaml');

async function extractRepo(repoId: string, repoPath: string): Promise<ExtractResult> {
  const nodes: FederationNode[] = [];
  const edges: ExtractResult['edges'] = [];
  const errors: ExtractResult['errors'] = [];
  const seenNodeIds = new Set<string>();

  for (const extractor of listExtractors()) {
    const result = await extractor.extract(repoId, repoPath, {});
    for (const node of result.nodes) {
      if (!seenNodeIds.has(node.id)) {
        seenNodeIds.add(node.id);
        nodes.push(node);
      }
    }
    edges.push(...result.edges);
    errors.push(...result.errors);
  }

  return { nodes, edges, errors };
}

describe('polyrepo-mini extract integration', () => {
  const manifest = loadManifest(MANIFEST_PATH);

  it('extracts cross-service signals from all mini repos', async () => {
    const orderRepo = manifest.repos.find((r) => r.id === 'order-service')!;
    const paymentRepo = manifest.repos.find((r) => r.id === 'payment-service')!;
    const notificationRepo = manifest.repos.find((r) => r.id === 'notification-service')!;

    const order = await extractRepo(orderRepo.id, orderRepo.absolutePath);
    const payment = await extractRepo(paymentRepo.id, paymentRepo.absolutePath);
    const notification = await extractRepo(notificationRepo.id, notificationRepo.absolutePath);

    const orderRefundClient = order.nodes.find(
      (n) =>
        n.type === 'http_client' &&
        n.props.method === 'POST' &&
        n.props.path === '/api/v1/refund',
    );
    expect(orderRefundClient).toBeDefined();
    expect(orderRefundClient!.repoId).toBe('order-service');

    const paymentRefundRoute = payment.nodes.find(
      (n) =>
        n.type === 'http_route' &&
        n.props.method === 'POST' &&
        n.props.path === '/api/v1/refund',
    );
    expect(paymentRefundRoute).toBeDefined();
    expect(paymentRefundRoute!.repoId).toBe('payment-service');

    const orderPublisher = order.nodes.find(
      (n) => n.type === 'mq_publisher' && n.props.topic === 'order.cancelled',
    );
    expect(orderPublisher).toBeDefined();
    expect(orderPublisher!.repoId).toBe('order-service');

    const notificationSubscriber = notification.nodes.find(
      (n) => n.type === 'mq_subscriber' && n.props.topic === 'order.cancelled',
    );
    expect(notificationSubscriber).toBeDefined();
    expect(notificationSubscriber!.repoId).toBe('notification-service');
  });

  it('runs all extractors on each repo without errors', async () => {
    for (const repo of manifest.repos) {
      const result = await extractRepo(repo.id, repo.absolutePath);
      expect(result.errors).toEqual([]);
      expect(result.nodes.length).toBeGreaterThan(0);
    }
  });
});
