import type { FederationEdge } from '../types/edge.js';
import type { FederationNode } from '../types/node.js';

export interface ExtractResult {
  nodes: FederationNode[];
  edges: FederationEdge[];
  errors: { file: string; message: string }[];
}

export interface RepoProfile {
  extractors?: { enabled?: string[] };
  patterns?: Record<string, unknown>;
}

export interface ExtractorPlugin {
  id: string;
  languages: string[];
  extract(repoId: string, rootPath: string, profile: RepoProfile): Promise<ExtractResult>;
}
