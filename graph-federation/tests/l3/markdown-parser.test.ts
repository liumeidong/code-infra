import { describe, it, expect } from 'vitest';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  extractMarkdownReferences,
  parseMarkdownFile,
  parseRepoMarkdownDocs,
} from '../../src/l3/markdown-parser.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const orderServiceRoot = path.join(
  __dirname,
  '../../fixtures/polyrepo-mini/order-service',
);
const repoId = 'order-service';

describe('markdown-parser', () => {
  it('extracts service, kafka topic, and POST /api references', () => {
    const content = [
      '# Order cancel flow',
      '',
      'Cancelling an order calls **payment-service** to issue a refund, then publishes to the `order.cancelled` Kafka topic.',
      'Use POST /api/v1/orders/:id/cancel to trigger cancellation.',
    ].join('\n');

    const refs = extractMarkdownReferences(content);
    expect(refs.some((ref) => ref.kind === 'service' && ref.value === 'payment-service')).toBe(
      true,
    );
    expect(refs.some((ref) => ref.kind === 'kafka_topic' && ref.value === 'order.cancelled')).toBe(
      true,
    );
    expect(
      refs.some(
        (ref) =>
          ref.kind === 'http_route' &&
          ref.method === 'POST' &&
          ref.value === '/api/v1/orders/:id/cancel',
      ),
    ).toBe(true);
  });

  it('parses order-cancel.md into doc/concept nodes and L3 edges', async () => {
    const result = await parseRepoMarkdownDocs(repoId, orderServiceRoot);

    const doc = result.nodes.find((node) => node.type === 'doc');
    expect(doc).toBeDefined();
    expect(doc!.id).toBe('order-service::doc:docs/order-cancel.md');
    expect(doc!.layer).toBe('L3');

    const concept = result.nodes.find((node) => node.type === 'concept');
    expect(concept).toBeDefined();
    expect(concept!.props.title).toBe('Order cancel flow');
    expect(concept!.id).toBe('order-service::concept:order-cancel-flow');

    const documentsEdge = result.edges.find((edge) => edge.type === 'documents');
    expect(documentsEdge).toBeDefined();
    expect(documentsEdge!.src).toBe(doc!.id);
    expect(documentsEdge!.dst).toBe(concept!.id);
    expect(documentsEdge!.confidence).toBe('extracted');

    const implementsEdges = result.edges.filter((edge) => edge.type === 'implements');
    expect(
      implementsEdges.some((edge) => edge.dst === 'payment-service::svc:payment-service'),
    ).toBe(true);
    expect(
      implementsEdges.some((edge) => edge.dst === 'order-service::mq:publish:order.cancelled'),
    ).toBe(true);
    expect(implementsEdges.every((edge) => edge.confidence === 'inferred')).toBe(true);
  });

  it('builds implements edges for explicit Kafka: lines', () => {
    const content = '# Refund\n\nKafka: payment.refunded\n';
    const filePath = path.join(orderServiceRoot, 'docs/refund.md');
    const parsed = parseMarkdownFile(repoId, orderServiceRoot, filePath, content);

    expect(
      parsed.edges.some(
        (edge) =>
          edge.type === 'implements' &&
          edge.dst === 'order-service::mq:publish:payment.refunded',
      ),
    ).toBe(true);
  });
});
