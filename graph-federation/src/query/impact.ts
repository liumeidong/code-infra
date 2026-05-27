import type { FederationEdge } from '../types/edge.js';
import type { FederationNode } from '../types/node.js';
import { bfs } from './bfs.js';
import {
  isTopicNode,
  nodeRepoId,
  openQueryDb,
  repoIdFromNodeId,
  serviceNodeId,
  topicLabel,
  type QueryDb,
} from './shared.js';

const CALLS = 'calls';
const SYMBOL_TO_L2_EDGE_TYPES = new Set(['defines_route', 'defines_client', 'uses_client']);
const FEDERATION_EDGE_TYPES = new Set([
  'http_calls',
  'event_flow',
  'grpc_calls',
  'reads',
  'writes',
  'publishes',
  'subscribes',
]);
const L2_NODE_TYPES = new Set([
  'http_route',
  'http_client',
  'mq_publisher',
  'mq_subscriber',
  'grpc_client',
  'grpc_server',
]);
const RESOURCE_TYPES = new Set(['db', 'cache', 'index', 'bucket']);
const MAX_AMBIGUOUS = 3;

export interface ImpactTreeNode {
  id: string;
  type: string;
  depth: number;
  children: ImpactTreeNode[];
  via?: {
    edgeId: string;
    edgeType: string;
    score: number;
  };
}

export interface AffectedSummary {
  services: string[];
  routes: string[];
  topics: string[];
  resources: string[];
}

export interface AmbiguousBranch {
  edgeId: string;
  type: string;
  from: string;
  to: string;
  score: number;
}

export interface FederationImpactResult {
  root: ImpactTreeNode;
  affected: AffectedSummary;
  ambiguous: AmbiguousBranch[];
  ambiguousCount: number;
}

export interface ImpactOptions {
  maxDepth?: number;
  minScore?: number;
}

function uniqueSorted(values: Iterable<string>): string[] {
  return [...new Set(values)].sort();
}

function symbolFilePath(node: FederationNode): string | undefined {
  const filePath = node.props.filePath ?? node.props.file;
  return typeof filePath === 'string' ? filePath : undefined;
}

function l2FilePath(node: FederationNode): string | undefined {
  const file = node.props.file;
  return typeof file === 'string' ? file : undefined;
}

function mapSymbolsToL2(
  symbolIds: Set<string>,
  db: QueryDb,
  nodesById: Map<string, FederationNode>,
): Set<string> {
  const l2Nodes = new Set<string>();

  for (const symbolId of symbolIds) {
    for (const edge of db.getOutgoingEdges(symbolId, SYMBOL_TO_L2_EDGE_TYPES)) {
      l2Nodes.add(edge.dst);
    }

    const symbol = nodesById.get(symbolId);
    const filePath = symbol ? symbolFilePath(symbol) : undefined;
    if (!filePath) {
      continue;
    }

    for (const node of nodesById.values()) {
      if (!L2_NODE_TYPES.has(node.type)) {
        continue;
      }
      if (nodeRepoId(node) !== nodeRepoId(symbol!)) {
        continue;
      }
      if (l2FilePath(node) === filePath) {
        l2Nodes.add(node.id);
      }
    }
  }

  return l2Nodes;
}

function buildTree(
  rootId: string,
  nodesById: Map<string, FederationNode>,
  parentMap: Map<string, { parent: string; via: FederationEdge }>,
): ImpactTreeNode {
  const node = nodesById.get(rootId);
  const children = [...parentMap.entries()]
    .filter(([, link]) => link.parent === rootId)
    .map(([childId]) => {
      const link = parentMap.get(childId)!;
      const child = buildTree(childId, nodesById, parentMap);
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

function assignDepths(
  node: ImpactTreeNode,
  depth: number,
  depthById: Map<string, number>,
): void {
  node.depth = depth;
  depthById.set(node.id, depth);
  for (const child of node.children) {
    assignDepths(child, depth + 1, depthById);
  }
}

export function collectAffectedFromNodes(
  nodeIds: Iterable<string>,
  nodesById: Map<string, FederationNode>,
): AffectedSummary {
  const services = new Set<string>();
  const routes = new Set<string>();
  const topics = new Set<string>();
  const resources = new Set<string>();

  for (const nodeId of nodeIds) {
    const node = nodesById.get(nodeId);
    if (!node) {
      continue;
    }

    if (node.type === 'service') {
      services.add(node.id);
      continue;
    }

    if (node.type === 'http_route' || node.type === 'http_client') {
      routes.add(node.id);
      const repoId = nodeRepoId(node);
      if (repoId) {
        services.add(serviceNodeId(repoId));
      }
      continue;
    }

    if (isTopicNode(node) || node.type === 'mq_publisher' || node.type === 'mq_subscriber') {
      topics.add(topicLabel(node));
      const repoId = nodeRepoId(node);
      if (repoId) {
        services.add(serviceNodeId(repoId));
      }
      continue;
    }

    if (RESOURCE_TYPES.has(node.type)) {
      resources.add(node.id);
      const repoId = nodeRepoId(node);
      if (repoId) {
        services.add(serviceNodeId(repoId));
      }
    }
  }

  return {
    services: uniqueSorted(services),
    routes: uniqueSorted(routes),
    topics: uniqueSorted(topics),
    resources: uniqueSorted(resources),
  };
}

export function formatAmbiguousBranches(edges: FederationEdge[]): {
  ambiguous: AmbiguousBranch[];
  ambiguousCount: number;
} {
  const deduped = new Map<string, FederationEdge>();
  for (const edge of edges) {
    deduped.set(edge.id, edge);
  }
  const sorted = [...deduped.values()].sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  return {
    ambiguous: sorted.slice(0, MAX_AMBIGUOUS).map((edge) => ({
      edgeId: edge.id,
      type: edge.type,
      from: edge.src,
      to: edge.dst,
      score: edge.score,
    })),
    ambiguousCount: sorted.length,
  };
}

function inferSymbolProps(symbolId: string): Record<string, unknown> {
  const match = /^([^:]+)::symbol:(.+):([^:]+)$/.exec(symbolId);
  if (!match) {
    return {};
  }
  return {
    file: match[2],
    filePath: match[2],
    name: match[3],
  };
}

export function federationImpact(
  db: QueryDb,
  symbolId: string,
  options: ImpactOptions = {},
): FederationImpactResult {
  const maxDepth = options.maxDepth ?? 3;
  const minScore = options.minScore ?? 0.5;

  const rootNode =
    db.getNode(symbolId) ??
    ({
      id: symbolId,
      type: 'symbol',
      repoId: repoIdFromNodeId(symbolId),
      layer: 'L1',
      props: inferSymbolProps(symbolId),
    } as FederationNode);

  if (!rootNode.repoId && !repoIdFromNodeId(symbolId)) {
    throw new Error(`Symbol not found: ${symbolId}`);
  }

  const repoId = nodeRepoId(rootNode) ?? repoIdFromNodeId(symbolId);
  if (!repoId) {
    throw new Error(`Unable to resolve repo for symbol: ${symbolId}`);
  }

  const nodesById = new Map(db.getAllNodes().map((node) => [node.id, node]));
  if (!nodesById.has(symbolId)) {
    nodesById.set(symbolId, rootNode);
  }
  const parentMap = new Map<string, { parent: string; via: FederationEdge }>();
  const touchedSymbols = new Set<string>([symbolId]);

  const localBfs = bfs(
    [symbolId],
    (nodeId, direction) => {
      const edges =
        direction === 'out'
          ? db.getOutgoingEdges(nodeId, new Set([CALLS]))
          : db.getIncomingEdges(nodeId, new Set([CALLS]));

      return edges
        .filter((edge) => {
          const other = direction === 'out' ? edge.dst : edge.src;
          return other.startsWith(`${repoId}::`);
        })
        .map((edge) => ({
          nodeId: direction === 'out' ? edge.dst : edge.src,
          edge,
        }));
    },
    { maxDepth, minScore, direction: 'both' },
  );

  for (const [nodeId, visit] of localBfs.visited) {
    touchedSymbols.add(nodeId);
    if (!nodesById.has(nodeId) && nodeId.includes('::symbol:')) {
      nodesById.set(nodeId, {
        id: nodeId,
        type: 'symbol',
        repoId: repoIdFromNodeId(nodeId),
        layer: 'L1',
        props: inferSymbolProps(nodeId),
      });
    }
    if (visit.via) {
      const edge = db.getAllEdges().find((item) => item.id === visit.via!.edgeId);
      if (edge) {
        parentMap.set(nodeId, { parent: visit.via.parent, via: edge });
      }
    }
  }

  const l2Seeds = mapSymbolsToL2(touchedSymbols, db, nodesById);
  const federationSeeds = new Set([...touchedSymbols, ...l2Seeds]);

  const federationBfs = bfs(
    [...federationSeeds],
    (nodeId, direction) => {
      const edges =
        direction === 'out'
          ? db.getOutgoingEdges(nodeId, FEDERATION_EDGE_TYPES)
          : db.getIncomingEdges(nodeId, FEDERATION_EDGE_TYPES);

      return edges.map((edge) => ({
        nodeId: direction === 'out' ? edge.dst : edge.src,
        edge,
      }));
    },
    { maxDepth, minScore, direction: 'both' },
  );

  for (const [nodeId, visit] of federationBfs.visited) {
    if (visit.via) {
      const edge = db.getAllEdges().find((item) => item.id === visit.via!.edgeId);
      if (edge && !parentMap.has(nodeId)) {
        parentMap.set(nodeId, { parent: visit.via.parent, via: edge });
      }
    }
  }

  const allVisited = new Set<string>([
    ...localBfs.visited.keys(),
    ...federationBfs.visited.keys(),
  ]);

  const root = buildTree(symbolId, nodesById, parentMap);
  const depthById = new Map<string, number>();
  assignDepths(root, 0, depthById);

  const ambiguousEdges = [...localBfs.ambiguous, ...federationBfs.ambiguous];
  const { ambiguous, ambiguousCount } = formatAmbiguousBranches(ambiguousEdges);

  return {
    root,
    affected: collectAffectedFromNodes(allVisited, nodesById),
    ambiguous,
    ambiguousCount,
  };
}

export function federationImpactFromDbPath(
  dbPath: string,
  symbolId: string,
  options: ImpactOptions = {},
): FederationImpactResult {
  const db = openQueryDb(dbPath);
  try {
    return federationImpact(db, symbolId, options);
  } finally {
    db.close();
  }
}
