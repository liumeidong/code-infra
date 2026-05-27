import type { FederationEdge } from '../types/edge.js';

export interface MqPublisher {
  repoId: string;
  topic: string;
  nodeId: string;
}

export interface MqSubscriber {
  repoId: string;
  topic: string;
  nodeId: string;
}

function topicNodeId(topic: string): string {
  return `topic::${topic}`;
}

function makeEdgeId(kind: string, src: string, dst: string): string {
  return `mq:${kind}:${src}->${dst}`;
}

export function linkMq(
  publishers: MqPublisher[],
  subscribers: MqSubscriber[],
): FederationEdge[] {
  const edges: FederationEdge[] = [];
  const subscribersByTopic = new Map<string, MqSubscriber[]>();

  for (const subscriber of subscribers) {
    const group = subscribersByTopic.get(subscriber.topic) ?? [];
    group.push(subscriber);
    subscribersByTopic.set(subscriber.topic, group);
  }

  for (const publisher of publishers) {
    const topicSubs = subscribersByTopic.get(publisher.topic);
    if (!topicSubs || topicSubs.length === 0) {
      continue;
    }

    const topicId = topicNodeId(publisher.topic);

    edges.push({
      id: makeEdgeId('publish', publisher.nodeId, topicId),
      type: 'publishes',
      src: publisher.nodeId,
      dst: topicId,
      confidence: 'extracted',
      source: 'linker',
      evidence: [publisher.topic],
      score: 0.9,
      repoId: publisher.repoId,
    });

    for (const subscriber of topicSubs) {
      edges.push({
        id: makeEdgeId('subscribe', subscriber.nodeId, topicId),
        type: 'subscribes',
        src: subscriber.nodeId,
        dst: topicId,
        confidence: 'extracted',
        source: 'linker',
        evidence: [subscriber.topic],
        score: 0.9,
        repoId: subscriber.repoId,
      });

      if (publisher.repoId === subscriber.repoId) {
        continue;
      }

      const crossRepoMatches = topicSubs.filter((sub) => sub.repoId !== publisher.repoId);
      const isUnique = crossRepoMatches.length === 1;
      const confidence = isUnique ? 'extracted' : 'ambiguous';
      const score = isUnique ? 0.9 : 0.4;

      edges.push({
        id: makeEdgeId('event', publisher.nodeId, subscriber.nodeId),
        type: 'event_flow',
        src: publisher.nodeId,
        dst: subscriber.nodeId,
        confidence,
        source: 'linker',
        evidence: [publisher.topic],
        score,
        repoId: publisher.repoId,
      });
    }
  }

  return edges;
}
