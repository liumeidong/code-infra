import type { FederationEdge } from '../types/edge.js';
import { normalizePath } from './normalize-path.js';

export interface HttpRoute {
  repoId: string;
  method: string;
  path: string;
  nodeId: string;
}

export interface HttpClient {
  repoId: string;
  method: string;
  path: string;
  nodeId: string;
  targetService?: string;
}

function methodsCompatible(a: string, b: string): boolean {
  return a.toUpperCase() === b.toUpperCase();
}

function resolveTargetService(
  client: HttpClient,
  envMap: Record<string, string>,
): string | undefined {
  if (!client.targetService) {
    return undefined;
  }
  return envMap[client.targetService] ?? client.targetService;
}

function makeEdgeId(src: string, dst: string): string {
  return `http:${src}->${dst}`;
}

export function linkHttp(
  clients: HttpClient[],
  routes: HttpRoute[],
  envMap: Record<string, string>,
): FederationEdge[] {
  const edges: FederationEdge[] = [];

  for (const client of clients) {
    const clientPath = normalizePath(client.path);
    const targetService = resolveTargetService(client, envMap);

    const candidates = routes.filter(
      (route) =>
        methodsCompatible(client.method, route.method) &&
        normalizePath(route.path) === clientPath,
    );

    if (candidates.length === 0) {
      continue;
    }

    let matches = candidates;
    if (targetService) {
      const boosted = candidates.filter((route) => route.repoId === targetService);
      if (boosted.length >= 1) {
        matches = boosted;
      }
    }

    const isUnique = matches.length === 1;
    const confidence = isUnique ? 'extracted' : 'ambiguous';
    const score = isUnique ? 0.9 : 0.4;

    for (const route of matches) {
      edges.push({
        id: makeEdgeId(client.nodeId, route.nodeId),
        type: 'http_calls',
        src: client.nodeId,
        dst: route.nodeId,
        confidence,
        source: 'linker',
        evidence: [`${client.method.toUpperCase()} ${clientPath}`],
        score,
        repoId: client.repoId,
      });
    }
  }

  return edges;
}
