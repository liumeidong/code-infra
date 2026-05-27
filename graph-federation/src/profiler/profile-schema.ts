import { z } from 'zod';

export const RepoProfileSchema = z.object({
  repo_id: z.string(),
  stack_signal_hash: z.string().optional(),
  extractors: z
    .object({
      enabled: z.array(z.string()).optional(),
      disabled: z.array(z.string()).optional(),
    })
    .optional(),
  patterns: z.record(z.unknown()).optional(),
  env_map_suggestions: z.record(z.string()).optional(),
  confidence: z.enum(['inferred', 'extracted', 'ambiguous']).default('inferred'),
  profiled_at: z.string().optional(),
});

export type RepoProfile = z.infer<typeof RepoProfileSchema>;

/** Profile fields consumed by extractors (subset of full schema). */
export type ExtractorProfile = Pick<RepoProfile, 'extractors' | 'patterns'>;
