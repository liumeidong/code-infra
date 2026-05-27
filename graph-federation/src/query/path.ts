import type { FederationNode } from '../types/node.js';
import { openQueryDb, serviceNodeId, nodeRepoId, type QueryDb } from './shared.js';

const PATH_EDGE_TYPES = new Set([
  'http_calls',
  'event_flow',
  'grpc_calls',
  'reads',
  'writes',
  'publishes',
  'subscribes',
]);

export interface FederationPathResult {
  from: string;
  to: string;
  found: boolean;
  length: number;
  path: string[];
  edges: string[];
}

function resolveServiceNodeId(db: QueryDb, service: string): string {
  const direct = db.getNode(service);
  if (direct?.type === 'service') {
    return direct.id;
  }
  const canonical = serviceNodeId(service);
  if (db.getNode(canonical)) {
    return canonical;
  }
  throw new Error(`Service not found: ${service}`);
}

function repoNodes(db: QueryDb, repoId: string): FederationNode[] {
  return db.getAllNodes().filter((node) => nodeRepoId(node) === repoId);
}

export function federationPath(
  db: QueryDb,
  fromService: string,
  toService: string,
): FederationPathResult {
  const fromId = resolveServiceNodeId(db, fromService);
  const toId = resolveServiceNodeId(db, toService);
  const fromRepo = nodeRepoId(db.getNode(fromId)!);
  const toRepo = nodeRepoId(db.getNode(toId)!);

  if (!fromRepo || !toRepo) {
    throw new Error('Unable to resolve repo for service nodes');
  }

  const startIds = new Set<string>([fromId, ...repoNodes(db, fromRepo).map((node) => node.id)]);
  const targetIds = new Set<string>([toId, ...repoNodes(db, toRepo).map((node) => node.id)]);

  const prev = new Map<string, { parent: string; edgeId: string }>();
  const queue: string[] = [...startIds];
  const visited = new Set<string>(queue);
  let foundTarget: string | undefined;

  for (const startId of queue) {
    prev.set(startId, { parent: startId, edgeId: '' });
  }

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (targetIds.has(current)) {
      foundTarget = current;
      break;
    }

    const edgeGroups = [
      ...db.getOutgoingEdges(current, PATH_EDGE_TYPES),
      ...db.getIncomingEdges(current, PATH_EDGE_TYPES),
    ];

    for (const edge of edgeGroups) {
      const neighbors = [edge.src, edge.dst].filter((nodeId) => nodeId !== current);
      for (const neighbor of neighbors) {
        if (visited.has(neighbor)) {
          continue;
        }
        visited.add(neighbor);
        prev.set(neighbor, { parent: current, edgeId: edge.id });
        queue.push(neighbor);
      }
    }
  }

  if (!foundTarget) {
    return {
      from: fromId,
      to: toId,
      found: false,
      length: 0,
      path: [],
      edges: [],
    };
  }

  const nodePath: string[] = [];
  const edgeIds: string[] = [];
  let cursor: string | undefined = foundTarget;

  while (cursor && prev.has(cursor)) {
    nodePath.unshift(cursor);
    const link: { parent: string; edgeId: string } = prev.get(cursor)!;
    if (link.edgeId) {
      edgeIds.unshift(link.edgeId);
    }
    if (cursor === link.parent) {
      break;
    }
    cursor = link.parent;
  }

  if (nodePath[0] !== fromId && nodeRepoId(db.getNode(nodePath[0])!) === fromRepo) {
    nodePath.unshift(fromId);
  }
  if (nodePath[nodePath.length - 1] !== toId) {
    nodePath.push(toId);
  }

  return {
    from: fromId,
    to: toId,
    found: true,
    length: Math.max(0, nodePath.length - 1),
    path: nodePath,
    edges: edgeIds,
  };
}

export function federationPathFromDbPath(
  dbPath: string,
  fromService: string,
  toService: string,
): FederationPathResult {
  const db = openQueryDb(dbPath);
  try {
    return federationPath(db, fromService, toService);
  } finally {
    db.close();
  }
}
