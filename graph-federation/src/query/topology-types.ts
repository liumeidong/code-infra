export const TOPOLOGY_NODE_TYPES = new Set([
  'service',
  'db',
  'cache',
  'redis',
  'mq_topic',
  'gateway',
  'http_route',
  'http_client',
  'mq_publisher',
  'mq_subscriber',
  'grpc_client',
  'grpc_service',
  'doc',
  'concept',
]);

export const REPO_SUBGRAPH_NODE_TYPES = new Set([
  'symbol',
  'file',
  'http_route',
  'http_client',
  'mq_publisher',
  'mq_subscriber',
  'grpc_client',
  'grpc_service',
  'defines_route',
]);

export function isTopologyNodeType(type: string): boolean {
  return TOPOLOGY_NODE_TYPES.has(type);
}

export function nodeLabel(node: { id: string; type: string; props: Record<string, unknown> }): string {
  const name = node.props.name ?? node.props.label ?? node.props.path;
  if (typeof name === 'string' && name.length > 0) return name;
  const short = node.id.split('::').pop() ?? node.id;
  return short;
}
