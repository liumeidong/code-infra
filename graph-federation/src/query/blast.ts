import type { FederationEdge } from '../types/edge.js';
import type { FederationNode } from '../types/node.js';
import { bfs } from './bfs.js';
import {
  isTopicNode,
  nodeRepoId,
  openQueryDb,
  serviceNodeId,
  topicLabel,
  type QueryDb,
} from './shared.js';
import {
  collectAffectedFromNodes,
  formatAmbiguousBranches,
  type AffectedSummary,
  type AmbiguousBranch,
  type ImpactTreeNode,
} from './impact.js';

const BLAST_EDGE_TYPES = new Set([
  'http_calls',
  'event_flow',
  'grpc_calls',
  'reads',
  'writes',
  'publishes',
  'subscribes',
]);
const BLAST_ROOT_TYPES = new Set(['http_route', 'mq_publisher', 'mq_subscriber', 'mq_topic']);

export interface FederationBlastResult {
  root: ImpactTreeNode;
  affected: AffectedSummary;
  ambiguous: AmbiguousBranch[];
  ambiguousCount: number;
}

export interface BlastOptions {
  maxDepth?: number;
  minScore?: number;
}

function isBlastRoot(node: FederationNode): boolean {
  if (BLAST_ROOT_TYPES.has(node.type)) {
    return true;
  }
  return isTopicNode(node);
}

function buildBlastTree(
  rootId: string,
  nodesById: Map<string, FederationNode>,
  parentMap: Map<string, { parent: string; via: FederationEdge }>,
): ImpactTreeNode {
  const node = nodesById.get(rootId);
  const children = [...parentMap.entries()]
    .filter(([, link]) => link.parent === rootId)
    .map(([childId]) => {
      const link = parentMap.get(childId)!;
      const child = buildBlastTree(childId, nodesById, parentMap);
      child.via = {
        edgeId: link.via.id,
        edgeType: link.via.type,
        score: link.via.score,
      };
      return child;
    })
    .sort((a, b) => a.id.localeCompare(b.id));

  return {
    id: rootId,
    type: node?.type ?? 'unknown',
    depth: 0,
    children,
  };
}

function assignTreeDepth(node: ImpactTreeNode, depth: number): void {
  node.depth = depth;
  for (const child of node.children) {
    assignTreeDepth(child, depth + 1);
  }
}

export function federationBlast(
  db: QueryDb,
  nodeId: string,
  options: BlastOptions = {},
): FederationBlastResult {
  const maxDepth = options.maxDepth ?? 3;
  const minScore = options.minScore ?? 0.5;

  const rootNode = db.getNode(nodeId);
  if (!rootNode) {
    throw new Error(`Node not found: ${nodeId}`);
  }
  if (!isBlastRoot(rootNode) && !isTopicNode(rootNode)) {
    throw new Error(`Blast root must be http_route or mq node, got: ${rootNode.type}`);
  }

  const nodesById = new Map(db.getAllNodes().map((node) => [node.id, node]));
  const parentMap = new Map<string, { parent: string; via: FederationEdge }>();

  const blastBfs = bfs(
    [nodeId],
    (currentId, direction) => {
      const edges =
        direction === 'out'
          ? db.getOutgoingEdges(currentId, BLAST_EDGE_TYPES)
          : db.getIncomingEdges(currentId, BLAST_EDGE_TYPES);
      return edges.map((edge) => ({
        nodeId: direction === 'out' ? edge.dst : edge.src,
        edge,
      }));
    },
    { maxDepth, minScore, direction: 'both' },
  );

  for (const [visitedId, visit] of blastBfs.visited) {
    if (visit.via) {
      const edge = db.getAllEdges().find((item) => item.id === visit.via!.edgeId);
      if (edge) {
        parentMap.set(visitedId, { parent: visit.via.parent, via: edge });
      }
    }
  }

  const root = buildBlastTree(nodeId, nodesById, parentMap);
  assignTreeDepth(root, 0);

  const { ambiguous, ambiguousCount } = formatAmbiguousBranches(blastBfs.ambiguous);

  return {
    root,
    affected: collectAffectedFromNodes([...blastBfs.visited.keys()], nodesById),
    ambiguous,
    ambiguousCount,
  };
}

export function federationBlastFromDbPath(
  dbPath: string,
  nodeId: string,
  options: BlastOptions = {},
): FederationBlastResult {
  const db = openQueryDb(dbPath);
  try {
    return federationBlast(db, nodeId, options);
  } finally {
    db.close();
  }
}
