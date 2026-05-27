export type Confidence = 'extracted' | 'inferred' | 'ambiguous';

export interface FederationEdge {
  id: string;
  type: string;
  src: string;
  dst: string;
  confidence: Confidence;
  source: string;
  evidence: string[];
  score: number;
  repoId?: string | null;
}
