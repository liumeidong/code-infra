import { openQueryDb } from './shared.js';
import { REPO_SUBGRAPH_NODE_TYPES, nodeLabel } from './topology-types.js';
import type { TopologyNode, TopologyEdge, TopologyResponse } from './topology.js';

export interface RepoSubgraphResponse extends TopologyResponse {
  reason?: 'no_l1_data' | 'repo_not_found';
}

export function federationRepoSubgraphFromDbPath(
  dbPath: string,
  repoId: string,
): RepoSubgraphResponse {
  const db = openQueryDb(dbPath);
  try {
    const prefix = `${repoId}::`;
    const nodes: TopologyNode[] = [];
    for (const node of db.getAllNodes()) {
      if (!node.id.startsWith(prefix)) continue;
      if (!REPO_SUBGRAPH_NODE_TYPES.has(node.type)) continue;
      nodes.push({
        id: node.id,
        type: node.type,
        repoId: node.repoId ?? repoId,
        layer: String(node.layer),
        label: nodeLabel(node),
        props: node.props,
      });
    }

    if (nodes.length === 0) {
      const hasService = db.getNode(`${repoId}::svc:${repoId}`);
      return {
        nodes: [],
        edges: [],
        stats: { nodeCount: 0, edgeCount: 0, ambiguousEdges: 0 },
        reason: hasService ? 'no_l1_data' : 'repo_not_found',
      };
    }

    const idSet = new Set(nodes.map((n) => n.id));
    const edges: TopologyEdge[] = [];
    let ambiguousEdges = 0;

    for (const edge of db.getAllEdges()) {
      if (!idSet.has(edge.src) || !idSet.has(edge.dst)) continue;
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

    return {
      nodes,
      edges,
      stats: { nodeCount: nodes.length, edgeCount: edges.length, ambiguousEdges },
    };
  } finally {
    db.close();
  }
}
