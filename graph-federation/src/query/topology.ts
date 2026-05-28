import { openQueryDb } from './shared.js';
import { isTopologyNodeType, nodeLabel } from './topology-types.js';

export interface TopologyNode {
  id: string;
  type: string;
  repoId?: string;
  layer: string;
  label: string;
  props: Record<string, unknown>;
}

export interface TopologyEdge {
  id: string;
  type: string;
  src: string;
  dst: string;
  confidence: string;
  score: number;
}

export interface TopologyResponse {
  nodes: TopologyNode[];
  edges: TopologyEdge[];
  stats: { nodeCount: number; edgeCount: number; ambiguousEdges: number };
}

export function federationTopologyFromDbPath(dbPath: string): TopologyResponse {
  const db = openQueryDb(dbPath);
  try {
    const allNodes = db.getAllNodes();
    const nodeMap = new Map<string, TopologyNode>();

    for (const node of allNodes) {
      if (!isTopologyNodeType(node.type)) continue;
      nodeMap.set(node.id, {
        id: node.id,
        type: node.type,
        repoId: node.repoId ?? undefined,
        layer: String(node.layer),
        label: nodeLabel(node),
        props: node.props,
      });
    }

    const edges: TopologyEdge[] = [];
    let ambiguousEdges = 0;

    for (const edge of db.getAllEdges()) {
      const srcIn = nodeMap.has(edge.src);
      const dstIn = nodeMap.has(edge.dst);
      if (!srcIn && !dstIn) continue;
      if (!srcIn || !dstIn) {
        const otherId = srcIn ? edge.dst : edge.src;
        const other = db.getNode(otherId);
        if (!other || !isTopologyNodeType(other.type)) continue;
        nodeMap.set(other.id, {
          id: other.id,
          type: other.type,
          repoId: other.repoId ?? undefined,
          layer: String(other.layer),
          label: nodeLabel(other),
          props: other.props,
        });
      }
      if (!nodeMap.has(edge.src) || !nodeMap.has(edge.dst)) continue;
      if (edge.confidence === 'ambiguous') ambiguousEdges += 1;
      edges.push({
        id: edge.id,
        type: edge.type,
        src: edge.src,
        dst: edge.dst,
        confidence: edge.confidence,
        score: edge.score,
      });
    }

    const nodes = [...nodeMap.values()];
    return {
      nodes,
      edges,
      stats: { nodeCount: nodes.length, edgeCount: edges.length, ambiguousEdges },
    };
  } finally {
    db.close();
  }
}
