import Database from 'better-sqlite3';
import type { FederationEdge, Confidence } from '../types/edge.js';
import type { FederationNode } from '../types/node.js';
import { findSharedResources, type SharedResourceGroup } from '../linker/l0-shared.js';

interface NodeRow {
  id: string;
  type: string;
  repo_id: string | null;
  layer: string;
  props: string;
}

interface EdgeRow {
  id: string;
  type: string;
  src: string;
  dst: string;
  confidence: string;
  source: string;
  evidence: string;
  score: number;
  repo_id: string | null;
}

function rowToNode(row: NodeRow): FederationNode {
  return {
    id: row.id,
    type: row.type,
    repoId: row.repo_id,
    layer: row.layer,
    props: JSON.parse(row.props) as Record<string, unknown>,
  };
}

function rowToEdge(row: EdgeRow): FederationEdge {
  return {
    id: row.id,
    type: row.type,
    src: row.src,
    dst: row.dst,
    confidence: row.confidence as Confidence,
    source: row.source,
    evidence: JSON.parse(row.evidence) as string[],
    score: row.score,
    repoId: row.repo_id,
  };
}

export interface QueryDb {
  getNode(id: string): FederationNode | undefined;
  getAllNodes(): FederationNode[];
  getAllEdges(): FederationEdge[];
  getOutgoingEdges(nodeId: string, types?: Set<string>): FederationEdge[];
  getIncomingEdges(nodeId: string, types?: Set<string>): FederationEdge[];
  close(): void;
}

export function openQueryDb(dbPath: string): QueryDb {
  const db = new Database(dbPath, { readonly: true });

  const getNodeStmt = db.prepare('SELECT * FROM nodes WHERE id = ?');
  const allNodesStmt = db.prepare('SELECT * FROM nodes');
  const allEdgesStmt = db.prepare('SELECT * FROM edges');
  const outEdgesStmt = db.prepare('SELECT * FROM edges WHERE src = ?');
  const inEdgesStmt = db.prepare('SELECT * FROM edges WHERE dst = ?');

  return {
    getNode(id: string) {
      const row = getNodeStmt.get(id) as NodeRow | undefined;
      return row ? rowToNode(row) : undefined;
    },

    getAllNodes() {
      return (allNodesStmt.all() as NodeRow[]).map(rowToNode);
    },

    getAllEdges() {
      return (allEdgesStmt.all() as EdgeRow[]).map(rowToEdge);
    },

    getOutgoingEdges(nodeId: string, types?: Set<string>) {
      const rows = outEdgesStmt.all(nodeId) as EdgeRow[];
      const edges = rows.map(rowToEdge);
      return types ? edges.filter((edge) => types.has(edge.type)) : edges;
    },

    getIncomingEdges(nodeId: string, types?: Set<string>) {
      const rows = inEdgesStmt.all(nodeId) as EdgeRow[];
      const edges = rows.map(rowToEdge);
      return types ? edges.filter((edge) => types.has(edge.type)) : edges;
    },

    close() {
      db.close();
    },
  };
}

export function repoIdFromNodeId(nodeId: string): string | undefined {
  const match = /^([^:]+)::/.exec(nodeId);
  return match?.[1];
}

export function serviceNodeId(repoId: string): string {
  return `${repoId}::svc:${repoId}`;
}

export function nodeRepoId(node: FederationNode): string | undefined {
  if (node.repoId) {
    return node.repoId;
  }
  return repoIdFromNodeId(node.id);
}

export function isTopicNode(node: FederationNode): boolean {
  return node.id.startsWith('topic::') || node.type === 'mq_topic';
}

export function topicLabel(node: FederationNode): string {
  if (node.id.startsWith('topic::')) {
    return node.id.slice('topic::'.length);
  }
  if (typeof node.props.topic === 'string') {
    return node.props.topic;
  }
  return node.id;
}

export function federationShared(
  db: QueryDb,
  resourceId?: string,
): SharedResourceGroup[] {
  const groups = findSharedResources(db.getAllNodes(), db.getAllEdges());
  if (!resourceId) {
    return groups;
  }
  return groups.filter((group) => group.resourceId === resourceId);
}

export function federationSharedFromDbPath(
  dbPath: string,
  resourceId?: string,
): SharedResourceGroup[] {
  const db = openQueryDb(dbPath);
  try {
    return federationShared(db, resourceId);
  } finally {
    db.close();
  }
}
