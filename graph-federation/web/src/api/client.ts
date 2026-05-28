export type RepoKind = 'frontend' | 'backend' | 'infra';

export interface ManifestRepoInput {
  id: string;
  path: string;
  kind: RepoKind;
  languages: string[];
  codegraph?: boolean;
  profile_override?: string;
}

export interface ManifestInput {
  version: 1;
  org: string;
  root: string;
  strict_profile?: boolean;
  env_map?: Record<string, string>;
  repos: ManifestRepoInput[];
}

export interface MetaResponse {
  org: string;
  manifestPath: string;
  root: string;
  ready: boolean;
  initializedAt?: string;
}

export interface RepoStatusRow {
  repoId: string;
  status: 'ok' | 'warn' | 'error' | 'never';
  pathExists: boolean;
  inLastSync: boolean;
}

export interface StatusResponse {
  ready: boolean;
  status: {
    ready: boolean;
    missing: string[];
    manifestPath: string;
    federationDir: string;
    dbPath: string;
    hasDb: boolean;
    hasManifestCopy: boolean;
    hasStateJson: boolean;
    initializedAt?: string;
  };
  lastSync?: {
    at: string;
    repos: string[];
    nodes: number;
  };
  repos: RepoStatusRow[];
  stats: {
    repoCount: number;
    okRepos: number;
    errorRepos: number;
    neverRepos: number;
  };
}

export interface TopologyNode {
  id: string;
  type: string;
  repoId?: string;
  layer: string;
  label: string;
  props: Record<string, unknown>;
}

export interface TopologyEdge {
  id: string;
  type: string;
  src: string;
  dst: string;
  confidence: string;
  score: number;
}

export interface TopologyResponse {
  nodes: TopologyNode[];
  edges: TopologyEdge[];
  stats: { nodeCount: number; edgeCount: number; ambiguousEdges: number };
  reason?: 'no_l1_data' | 'repo_not_found';
}

export interface ImpactResponse {
  root: {
    id: string;
    type: string;
    depth: number;
    children: Array<unknown>;
  };
  affected: {
    services: string[];
    routes: string[];
    topics: string[];
    resources: string[];
  };
  ambiguous: Array<{
    edgeId: string;
    type: string;
    from: string;
    to: string;
    score: number;
  }>;
  ambiguousCount: number;
}

export interface PathResponse {
  from: string;
  to: string;
  found: boolean;
  length: number;
  path: string[];
  edges: string[];
}

export interface EdgeResponse {
  found: boolean;
  edge_id: string;
  edge?: unknown;
}

export interface SyncResponse {
  ok?: boolean;
  repoId?: string;
  dryRun?: boolean;
  [key: string]: unknown;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    ...init,
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text || `${response.status} ${response.statusText}`);
  }
  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

export const api = {
  getMeta: () => request<MetaResponse>('/api/meta'),
  getStatus: () => request<StatusResponse>('/api/status'),
  getManifest: () => request<ManifestInput>('/api/manifest'),
  saveManifest: (manifest: ManifestInput) =>
    request<ManifestInput>('/api/manifest', {
      method: 'PUT',
      body: JSON.stringify(manifest),
    }),
  init: (repoId?: string) =>
    request<Record<string, unknown>>('/api/init', {
      method: 'POST',
      body: JSON.stringify({ repoId }),
    }),
  sync: (payload?: { repoId?: string; layer?: 'code' | 'integration' | 'l3'; dryRun?: boolean }) =>
    request<SyncResponse>('/api/sync', {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    }),
  getTopology: () => request<TopologyResponse>('/api/graph/topology'),
  getRepoSubgraph: (repoId: string) =>
    request<TopologyResponse>(`/api/graph/repo/${encodeURIComponent(repoId)}`),
  queryImpact: (symbolId: string, maxDepth?: number, minScore?: number) =>
    request<ImpactResponse>('/api/query/impact', {
      method: 'POST',
      body: JSON.stringify({ symbol_id: symbolId, max_depth: maxDepth, min_score: minScore }),
    }),
  queryPath: (fromService: string, toService: string) =>
    request<PathResponse>('/api/query/path', {
      method: 'POST',
      body: JSON.stringify({ from_service: fromService, to_service: toService }),
    }),
  getEdge: (edgeId: string) => request<EdgeResponse>(`/api/edges/${encodeURIComponent(edgeId)}`),
};
