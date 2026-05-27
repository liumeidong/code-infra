import { describe, it, expect } from 'vitest';
import { linkMq } from '../src/linker/mq-linker.js';

describe('linkMq', () => {
  it('links publisher and subscriber on exact topic match', () => {
    const publishers = [
      {
        repoId: 'order-service',
        topic: 'order.cancelled',
        nodeId: 'order-service::mq:publish:order.cancelled',
      },
    ];
    const subscribers = [
      {
        repoId: 'notification-service',
        topic: 'order.cancelled',
        nodeId: 'notification-service::mq:subscribe:order.cancelled',
      },
    ];

    const edges = linkMq(publishers, subscribers);
    expect(edges).toHaveLength(3);

    const publishes = edges.find((e) => e.type === 'publishes');
    expect(publishes).toBeDefined();
    expect(publishes!.src).toBe('order-service::mq:publish:order.cancelled');
    expect(publishes!.dst).toBe('topic::order.cancelled');
    expect(publishes!.confidence).toBe('extracted');

    const subscribes = edges.find((e) => e.type === 'subscribes');
    expect(subscribes).toBeDefined();
    expect(subscribes!.src).toBe('notification-service::mq:subscribe:order.cancelled');
    expect(subscribes!.dst).toBe('topic::order.cancelled');

    const eventFlow = edges.find((e) => e.type === 'event_flow');
    expect(eventFlow).toBeDefined();
    expect(eventFlow!.src).toBe('order-service::mq:publish:order.cancelled');
    expect(eventFlow!.dst).toBe('notification-service::mq:subscribe:order.cancelled');
    expect(eventFlow!.confidence).toBe('extracted');
    expect(eventFlow!.score).toBe(0.9);
  });

  it('does not emit event_flow for same-repo pub/sub', () => {
    const publishers = [
      {
        repoId: 'order-service',
        topic: 'order.updated',
        nodeId: 'order-service::mq:publish:order.updated',
      },
    ];
    const subscribers = [
      {
        repoId: 'order-service',
        topic: 'order.updated',
        nodeId: 'order-service::mq:subscribe:order.updated',
      },
    ];

    const edges = linkMq(publishers, subscribers);
    expect(edges.filter((e) => e.type === 'event_flow')).toHaveLength(0);
    expect(edges.filter((e) => e.type === 'publishes')).toHaveLength(1);
    expect(edges.filter((e) => e.type === 'subscribes')).toHaveLength(1);
  });

  it('returns ambiguous event_flow when multiple subscribers match', () => {
    const publishers = [
      {
        repoId: 'order-service',
        topic: 'order.cancelled',
        nodeId: 'order-service::mq:publish:order.cancelled',
      },
    ];
    const subscribers = [
      {
        repoId: 'notification-service',
        topic: 'order.cancelled',
        nodeId: 'notification-service::mq:subscribe:cancel-a',
      },
      {
        repoId: 'analytics-service',
        topic: 'order.cancelled',
        nodeId: 'analytics-service::mq:subscribe:cancel-b',
      },
    ];

    const edges = linkMq(publishers, subscribers);
    const eventFlows = edges.filter((e) => e.type === 'event_flow');
    expect(eventFlows).toHaveLength(2);
    expect(eventFlows.every((e) => e.confidence === 'ambiguous')).toBe(true);
    expect(eventFlows.every((e) => e.score === 0.4)).toBe(true);
  });

  it('ignores unmatched topics', () => {
    const publishers = [
      {
        repoId: 'order-service',
        topic: 'order.created',
        nodeId: 'order-service::mq:publish:order.created',
      },
    ];
    const subscribers = [
      {
        repoId: 'notification-service',
        topic: 'order.cancelled',
        nodeId: 'notification-service::mq:subscribe:order.cancelled',
      },
    ];

    const edges = linkMq(publishers, subscribers);
    expect(edges).toHaveLength(0);
  });
});
