import type { FederationEdge } from '../types/edge.js';
import type { FederationNode } from '../types/node.js';
import type { ExtractorProfile } from '../profiler/profile-schema.js';

export interface ExtractResult {
  nodes: FederationNode[];
  edges: FederationEdge[];
  errors: { file: string; message: string }[];
}

export type RepoProfile = ExtractorProfile;

export interface ExtractorPlugin {
  id: string;
  languages: string[];
  extract(repoId: string, rootPath: string, profile: RepoProfile): Promise<ExtractResult>;
}
