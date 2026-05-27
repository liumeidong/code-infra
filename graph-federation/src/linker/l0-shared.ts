import type { FederationEdge } from '../types/edge.js';
import type { FederationNode } from '../types/node.js';

export interface SharedResourceGroup {
  resourceId: string;
  resourceType: 'db' | 'cache';
  repoIds: string[];
}

const SHARED_RESOURCE_TYPES = new Set<string>(['db', 'cache']);
const SERVICE_EDGE_TYPES = new Set<string>(['reads', 'writes']);

function serviceRepoId(node: FederationNode): string | undefined {
  if (node.repoId) {
    return node.repoId;
  }
  const match = /^([^:]+)::svc:/.exec(node.id);
  return match?.[1];
}

export function findSharedResources(
  nodes: FederationNode[],
  edges: FederationEdge[],
): SharedResourceGroup[] {
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const servicesByResource = new Map<string, Set<string>>();

  for (const edge of edges) {
    if (!SERVICE_EDGE_TYPES.has(edge.type)) {
      continue;
    }

    const resource = nodeById.get(edge.dst);
    if (!resource || !SHARED_RESOURCE_TYPES.has(resource.type)) {
      continue;
    }

    const service = nodeById.get(edge.src);
    if (!service || service.type !== 'service') {
      continue;
    }

    const repoId = serviceRepoId(service);
    if (!repoId) {
      continue;
    }

    const repos = servicesByResource.get(resource.id) ?? new Set<string>();
    repos.add(repoId);
    servicesByResource.set(resource.id, repos);
  }

  const groups: SharedResourceGroup[] = [];

  for (const [resourceId, repoIds] of servicesByResource) {
    if (repoIds.size < 2) {
      continue;
    }

    const resource = nodeById.get(resourceId);
    if (!resource || (resource.type !== 'db' && resource.type !== 'cache')) {
      continue;
    }

    groups.push({
      resourceId,
      resourceType: resource.type,
      repoIds: [...repoIds].sort(),
    });
  }

  return groups.sort((a, b) => a.resourceId.localeCompare(b.resourceId));
}
