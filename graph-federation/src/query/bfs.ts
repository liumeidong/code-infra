import type { FederationEdge } from '../types/edge.js';

export interface BfsVia {
  edgeId: string;
  edgeType: string;
  score: number;
  confidence: string;
  parent: string;
}

export interface BfsVisit {
  depth: number;
  via?: BfsVia;
}

export interface BfsNeighbor {
  nodeId: string;
  edge: FederationEdge;
}

export interface BfsOptions {
  maxDepth: number;
  minScore: number;
  direction?: 'out' | 'in' | 'both';
}

export interface BfsResult {
  visited: Map<string, BfsVisit>;
  ambiguous: FederationEdge[];
}

export function bfs(
  startIds: string[],
  getNeighbors: (nodeId: string, direction: 'out' | 'in') => BfsNeighbor[],
  options: BfsOptions,
): BfsResult {
  const direction = options.direction ?? 'out';
  const visited = new Map<string, BfsVisit>();
  const ambiguous: FederationEdge[] = [];
  const queue: Array<{ nodeId: string; depth: number }> = [];

  for (const startId of startIds) {
    if (!visited.has(startId)) {
      visited.set(startId, { depth: 0 });
      queue.push({ nodeId: startId, depth: 0 });
    }
  }

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current.depth >= options.maxDepth) {
      continue;
    }

    const directions: Array<'out' | 'in'> =
      direction === 'both' ? ['out', 'in'] : [direction];

    for (const dir of directions) {
      for (const { nodeId, edge } of getNeighbors(current.nodeId, dir)) {
        if (edge.score < options.minScore) {
          continue;
        }

        if (edge.confidence === 'ambiguous') {
          ambiguous.push(edge);
        }

        if (visited.has(nodeId)) {
          continue;
        }

        visited.set(nodeId, {
          depth: current.depth + 1,
          via: {
            edgeId: edge.id,
            edgeType: edge.type,
            score: edge.score,
            confidence: edge.confidence,
            parent: current.nodeId,
          },
        });
        queue.push({ nodeId, depth: current.depth + 1 });
      }
    }
  }

  return { visited, ambiguous };
}
