import { describe, it, expect } from 'vitest';
import { linkGrpc } from '../src/linker/grpc-linker.js';

describe('linkGrpc', () => {
  it('links client to server on exact service and method match', () => {
    const servers = [
      {
        repoId: 'payment-service',
        service: 'payment.Payment',
        method: 'Refund',
        nodeId: 'payment-service::grpc:payment.Payment/Refund',
      },
    ];
    const clients = [
      {
        repoId: 'order-service',
        service: 'payment.Payment',
        method: 'Refund',
        nodeId: 'order-service::grpc:payment.Payment/Refund',
      },
    ];

    const edges = linkGrpc(clients, servers);
    expect(edges).toHaveLength(1);
    expect(edges[0].type).toBe('grpc_calls');
    expect(edges[0].src).toBe('order-service::grpc:payment.Payment/Refund');
    expect(edges[0].dst).toBe('payment-service::grpc:payment.Payment/Refund');
    expect(edges[0].confidence).toBe('extracted');
    expect(edges[0].score).toBe(0.9);
    expect(edges[0].evidence).toContain('payment.Payment/Refund');
  });

  it('returns ambiguous edges when multiple servers match', () => {
    const servers = [
      {
        repoId: 'payment-service',
        service: 'payment.Payment',
        method: 'Refund',
        nodeId: 'payment-service::grpc:a',
      },
      {
        repoId: 'payment-v2-service',
        service: 'payment.Payment',
        method: 'Refund',
        nodeId: 'payment-v2-service::grpc:b',
      },
    ];
    const clients = [
      {
        repoId: 'order-service',
        service: 'payment.Payment',
        method: 'Refund',
        nodeId: 'order-service::grpc:client',
      },
    ];

    const edges = linkGrpc(clients, servers);
    expect(edges).toHaveLength(2);
    expect(edges.every((e) => e.confidence === 'ambiguous')).toBe(true);
    expect(edges.every((e) => e.score === 0.4)).toBe(true);
  });

  it('ignores clients with no matching server', () => {
    const servers = [
      {
        repoId: 'payment-service',
        service: 'payment.Payment',
        method: 'Refund',
        nodeId: 'payment-service::grpc:refund',
      },
    ];
    const clients = [
      {
        repoId: 'order-service',
        service: 'payment.Payment',
        method: 'Capture',
        nodeId: 'order-service::grpc:capture',
      },
    ];

    const edges = linkGrpc(clients, servers);
    expect(edges).toHaveLength(0);
  });
});
