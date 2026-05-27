import { describe, it, expect } from 'vitest';
import { findSharedResources } from '../src/linker/l0-shared.js';
import type { FederationEdge } from '../src/types/edge.js';
import type { FederationNode } from '../src/types/node.js';

function makeEdge(
  type: string,
  src: string,
  dst: string,
): FederationEdge {
  return {
    id: `${type}:${src}->${dst}`,
    type,
    src,
    dst,
    confidence: 'extracted',
    source: 'static-config',
    evidence: [],
    score: 0.9,
  };
}

describe('findSharedResources', () => {
  it('groups services connected to the same db node', () => {
    const nodes: FederationNode[] = [
      {
        id: 'order-service::svc:order-service',
        type: 'service',
        repoId: 'order-service',
        layer: 'meta',
        props: {},
      },
      {
        id: 'payment-service::svc:payment-service',
        type: 'service',
        repoId: 'payment-service',
        layer: 'meta',
        props: {},
      },
      {
        id: 'shared::db:orders',
        type: 'db',
        layer: 'L0',
        props: { value: 'postgresql://orders' },
      },
    ];
    const edges = [
      makeEdge('writes', 'order-service::svc:order-service', 'shared::db:orders'),
      makeEdge('writes', 'payment-service::svc:payment-service', 'shared::db:orders'),
    ];

    const groups = findSharedResources(nodes, edges);
    expect(groups).toHaveLength(1);
    expect(groups[0].resourceId).toBe('shared::db:orders');
    expect(groups[0].resourceType).toBe('db');
    expect(groups[0].repoIds.sort()).toEqual(['order-service', 'payment-service']);
  });

  it('groups services connected to the same cache node', () => {
    const nodes: FederationNode[] = [
      {
        id: 'order-service::svc:order-service',
        type: 'service',
        repoId: 'order-service',
        layer: 'meta',
        props: {},
      },
      {
        id: 'notification-service::svc:notification-service',
        type: 'service',
        repoId: 'notification-service',
        layer: 'meta',
        props: {},
      },
      {
        id: 'shared::cache:redis',
        type: 'cache',
        layer: 'L0',
        props: { value: 'redis://localhost:6379' },
      },
    ];
    const edges = [
      makeEdge('reads', 'order-service::svc:order-service', 'shared::cache:redis'),
      makeEdge('reads', 'notification-service::svc:notification-service', 'shared::cache:redis'),
    ];

    const groups = findSharedResources(nodes, edges);
    expect(groups).toHaveLength(1);
    expect(groups[0].resourceType).toBe('cache');
    expect(groups[0].repoIds.sort()).toEqual(['notification-service', 'order-service']);
  });

  it('ignores resources used by only one service', () => {
    const nodes: FederationNode[] = [
      {
        id: 'order-service::svc:order-service',
        type: 'service',
        repoId: 'order-service',
        layer: 'meta',
        props: {},
      },
      {
        id: 'order-service::db:local',
        type: 'db',
        layer: 'L0',
        props: {},
      },
    ];
    const edges = [
      makeEdge('writes', 'order-service::svc:order-service', 'order-service::db:local'),
    ];

    const groups = findSharedResources(nodes, edges);
    expect(groups).toHaveLength(0);
  });

  it('ignores non db/cache resources', () => {
    const nodes: FederationNode[] = [
      {
        id: 'order-service::svc:order-service',
        type: 'service',
        repoId: 'order-service',
        layer: 'meta',
        props: {},
      },
      {
        id: 'payment-service::svc:payment-service',
        type: 'service',
        repoId: 'payment-service',
        layer: 'meta',
        props: {},
      },
      {
        id: 'shared::bucket:assets',
        type: 'bucket',
        layer: 'L0',
        props: {},
      },
    ];
    const edges = [
      makeEdge('writes', 'order-service::svc:order-service', 'shared::bucket:assets'),
      makeEdge('writes', 'payment-service::svc:payment-service', 'shared::bucket:assets'),
    ];

    const groups = findSharedResources(nodes, edges);
    expect(groups).toHaveLength(0);
  });
});
