import type { FederationEdge } from '../types/edge.js';

export interface GrpcMethod {
  repoId: string;
  service: string;
  method: string;
  nodeId: string;
}

function methodKey(service: string, method: string): string {
  return `${service}/${method}`;
}

function makeEdgeId(src: string, dst: string): string {
  return `grpc:${src}->${dst}`;
}

export function linkGrpc(
  clients: GrpcMethod[],
  servers: GrpcMethod[],
): FederationEdge[] {
  const edges: FederationEdge[] = [];
  const serversByKey = new Map<string, GrpcMethod[]>();

  for (const server of servers) {
    const key = methodKey(server.service, server.method);
    const group = serversByKey.get(key) ?? [];
    group.push(server);
    serversByKey.set(key, group);
  }

  for (const client of clients) {
    const key = methodKey(client.service, client.method);
    const candidates = serversByKey.get(key);
    if (!candidates || candidates.length === 0) {
      continue;
    }

    const isUnique = candidates.length === 1;
    const confidence = isUnique ? 'extracted' : 'ambiguous';
    const score = isUnique ? 0.9 : 0.4;

    for (const server of candidates) {
      edges.push({
        id: makeEdgeId(client.nodeId, server.nodeId),
        type: 'grpc_calls',
        src: client.nodeId,
        dst: server.nodeId,
        confidence,
        source: 'linker',
        evidence: [key],
        score,
        repoId: client.repoId,
      });
    }
  }

  return edges;
}
