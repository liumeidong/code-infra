import { describe, it, expect } from 'vitest';
import { linkHttp } from '../src/linker/http-linker.js';

describe('linkHttp', () => {
  it('links client to route on normalized path and method', () => {
    const routes = [
      {
        repoId: 'payment-service',
        method: 'POST',
        path: '/api/v1/refund',
        nodeId: 'payment-service::route:POST:/api/v1/refund',
      },
    ];
    const clients = [
      {
        repoId: 'order-service',
        method: 'POST',
        path: '/api/v1/refund',
        nodeId: 'order-service::client:refund',
      },
    ];

    const edges = linkHttp(clients, routes, {});
    expect(edges).toHaveLength(1);
    expect(edges[0].confidence).toBe('extracted');
    expect(edges[0].score).toBe(0.9);
    expect(edges[0].type).toBe('http_calls');
    expect(edges[0].src).toBe('order-service::client:refund');
    expect(edges[0].dst).toBe('payment-service::route:POST:/api/v1/refund');
  });

  it('matches paths after normalization', () => {
    const routes = [
      {
        repoId: 'payment-service',
        method: 'POST',
        path: '/api/v1/orders/{order_id}/cancel',
        nodeId: 'payment-service::route:cancel',
      },
    ];
    const clients = [
      {
        repoId: 'order-service',
        method: 'post',
        path: '/api/v1/orders/{id}/cancel/',
        nodeId: 'order-service::client:cancel',
      },
    ];

    const edges = linkHttp(clients, routes, {});
    expect(edges).toHaveLength(1);
    expect(edges[0].confidence).toBe('extracted');
  });

  it('returns ambiguous edges when multiple routes match', () => {
    const routes = [
      {
        repoId: 'payment-service',
        method: 'GET',
        path: '/api/v1/orders/:id',
        nodeId: 'payment-service::route:a',
      },
      {
        repoId: 'notification-service',
        method: 'GET',
        path: '/api/v1/orders/{id}',
        nodeId: 'notification-service::route:b',
      },
    ];
    const clients = [
      {
        repoId: 'order-service',
        method: 'GET',
        path: '/api/v1/orders/{id}',
        nodeId: 'order-service::client:get-order',
      },
    ];

    const edges = linkHttp(clients, routes, {});
    expect(edges).toHaveLength(2);
    expect(edges.every((e) => e.confidence === 'ambiguous')).toBe(true);
    expect(edges.every((e) => e.score === 0.4)).toBe(true);
  });

  it('boosts match using targetService', () => {
    const routes = [
      {
        repoId: 'payment-service',
        method: 'POST',
        path: '/api/v1/refund',
        nodeId: 'payment-service::route:refund',
      },
      {
        repoId: 'notification-service',
        method: 'POST',
        path: '/api/v1/refund',
        nodeId: 'notification-service::route:refund',
      },
    ];
    const clients = [
      {
        repoId: 'order-service',
        method: 'POST',
        path: '/api/v1/refund',
        nodeId: 'order-service::client:refund',
        targetService: 'payment-service',
      },
    ];

    const edges = linkHttp(clients, routes, {});
    expect(edges).toHaveLength(1);
    expect(edges[0].confidence).toBe('extracted');
    expect(edges[0].dst).toBe('payment-service::route:refund');
  });

  it('links frontend client to backend route with composed FastAPI prefix path', () => {
    const routes = [
      {
        repoId: 'bisheng',
        method: 'POST',
        path: '/api/v1/agent_kb/tasks/create_knowledge',
        nodeId: 'bisheng::route:POST:/api/v1/agent_kb/tasks/create_knowledge',
      },
    ];
    const clients = [
      {
        repoId: 'shenshan-agent',
        method: 'POST',
        path: '/api/v1/agent_kb/tasks/create_knowledge',
        nodeId: 'shenshan-agent::client:POST:/api/v1/agent_kb/tasks/create_knowledge',
      },
    ];

    const edges = linkHttp(clients, routes, {});
    expect(edges).toHaveLength(1);
    expect(edges[0].confidence).toBe('extracted');
    expect(edges[0].dst).toBe('bisheng::route:POST:/api/v1/agent_kb/tasks/create_knowledge');
  });

  it('boosts match using envMap', () => {
    const routes = [
      {
        repoId: 'payment-service',
        method: 'POST',
        path: '/api/v1/refund',
        nodeId: 'payment-service::route:refund',
      },
      {
        repoId: 'notification-service',
        method: 'POST',
        path: '/api/v1/refund',
        nodeId: 'notification-service::route:refund',
      },
    ];
    const clients = [
      {
        repoId: 'order-service',
        method: 'POST',
        path: '/api/v1/refund',
        nodeId: 'order-service::client:refund',
        targetService: 'PAYMENT_BASE_URL',
      },
    ];

    const edges = linkHttp(clients, routes, { PAYMENT_BASE_URL: 'payment-service' });
    expect(edges).toHaveLength(1);
    expect(edges[0].confidence).toBe('extracted');
    expect(edges[0].dst).toBe('payment-service::route:refund');
  });
});
