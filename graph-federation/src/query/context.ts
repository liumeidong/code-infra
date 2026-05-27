import type { FederationEdge } from '../types/edge.js';
import type { FederationNode } from '../types/node.js';
import { openQueryDb, type QueryDb } from './shared.js';

export interface ContextMatch {
  node: FederationNode;
  score: number;
  matchedOn: string[];
}

export interface FederationContextResult {
  query: string;
  matches: ContextMatch[];
  edges: FederationEdge[];
}

function nodeSearchText(node: FederationNode): string {
  const parts = [node.id, node.type, String(node.layer)];
  if (node.repoId) {
    parts.push(node.repoId);
  }
  for (const value of Object.values(node.props)) {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      parts.push(String(value));
    }
  }
  return parts.join(' ').toLowerCase();
}

function scoreMatch(text: string, tokens: string[]): { score: number; matchedOn: string[] } {
  const matchedOn: string[] = [];
  let score = 0;

  for (const token of tokens) {
    if (text.includes(token)) {
      matchedOn.push(token);
      score += token.length;
    }
  }

  return { score, matchedOn };
}

export function federationContext(db: QueryDb, query: string): FederationContextResult {
  const trimmed = query.trim().toLowerCase();
  const tokens = trimmed.split(/\s+/).filter(Boolean);

  const matches: ContextMatch[] = [];
  for (const node of db.getAllNodes()) {
    const text = nodeSearchText(node);
    const { score, matchedOn } =
      tokens.length > 0 ? scoreMatch(text, tokens) : { score: 0, matchedOn: [] as string[] };

    if (tokens.length === 0 || score > 0 || text.includes(trimmed)) {
      matches.push({
        node,
        score: score + (text.includes(trimmed) ? trimmed.length * 2 : 0),
        matchedOn,
      });
    }
  }

  matches.sort(
    (a, b) => b.score - a.score || a.node.id.localeCompare(b.node.id),
  );

  const topMatches = matches.slice(0, 20);
  const matchIds = new Set(topMatches.map((match) => match.node.id));
  const edges: FederationEdge[] = [];

  for (const edge of db.getAllEdges()) {
    if (matchIds.has(edge.src) || matchIds.has(edge.dst)) {
      edges.push(edge);
    }
  }

  return {
    query,
    matches: topMatches,
    edges,
  };
}

export function federationContextFromDbPath(
  dbPath: string,
  query: string,
): FederationContextResult {
  const db = openQueryDb(dbPath);
  try {
    return federationContext(db, query);
  } finally {
    db.close();
  }
}
