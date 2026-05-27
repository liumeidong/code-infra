export type NodeLayer = 'meta' | 'L1' | 'L2' | 'L0' | 'L3';

export interface FederationNode {
  id: string;
  type: string;
  repoId?: string | null;
  layer: NodeLayer | string;
  props: Record<string, unknown>;
}
