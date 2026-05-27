import Database from 'better-sqlite3';
import type { FederationEdge, Confidence } from '../types/edge.js';
import type { FederationNode } from '../types/node.js';
import { migrate } from './migrate.js';

export interface FederationDb {
  upsertNode(node: FederationNode): void;
  upsertEdge(edge: FederationEdge): void;
  getEdge(id: string): FederationEdge | undefined;
  nodeExists(id: string): boolean;
  countNodes(filter?: { type?: string }): number;
  close(): void;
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

export function openFederationDb(dbPath: string): FederationDb {
  const db = new Database(dbPath);
  migrate(db);

  const upsertNodeStmt = db.prepare(`
    INSERT INTO nodes (id, type, repo_id, layer, props)
    VALUES (@id, @type, @repo_id, @layer, @props)
    ON CONFLICT(id) DO UPDATE SET
      type = excluded.type,
      repo_id = excluded.repo_id,
      layer = excluded.layer,
      props = excluded.props
  `);

  const upsertEdgeStmt = db.prepare(`
    INSERT INTO edges (id, type, src, dst, confidence, source, evidence, score, repo_id)
    VALUES (@id, @type, @src, @dst, @confidence, @source, @evidence, @score, @repo_id)
    ON CONFLICT(id) DO UPDATE SET
      type = excluded.type,
      src = excluded.src,
      dst = excluded.dst,
      confidence = excluded.confidence,
      source = excluded.source,
      evidence = excluded.evidence,
      score = excluded.score,
      repo_id = excluded.repo_id
  `);

  const getEdgeStmt = db.prepare('SELECT * FROM edges WHERE id = ?');
  const nodeExistsStmt = db.prepare('SELECT 1 FROM nodes WHERE id = ?');
  const countAllNodesStmt = db.prepare('SELECT COUNT(*) as c FROM nodes');
  const countNodesByTypeStmt = db.prepare('SELECT COUNT(*) as c FROM nodes WHERE type = ?');

  return {
    upsertNode(node: FederationNode) {
      upsertNodeStmt.run({
        id: node.id,
        type: node.type,
        repo_id: node.repoId ?? null,
        layer: node.layer,
        props: JSON.stringify(node.props ?? {}),
      });
    },

    upsertEdge(edge: FederationEdge) {
      upsertEdgeStmt.run({
        id: edge.id,
        type: edge.type,
        src: edge.src,
        dst: edge.dst,
        confidence: edge.confidence,
        source: edge.source,
        evidence: JSON.stringify(edge.evidence ?? []),
        score: edge.score ?? 0.5,
        repo_id: edge.repoId ?? null,
      });
    },

    getEdge(id: string) {
      const row = getEdgeStmt.get(id) as EdgeRow | undefined;
      return row ? rowToEdge(row) : undefined;
    },

    nodeExists(id: string) {
      return nodeExistsStmt.get(id) !== undefined;
    },

    countNodes(filter?: { type?: string }) {
      if (filter?.type) {
        return (countNodesByTypeStmt.get(filter.type) as { c: number }).c;
      }
      return (countAllNodesStmt.get() as { c: number }).c;
    },

    close() {
      db.close();
    },
  };
}
