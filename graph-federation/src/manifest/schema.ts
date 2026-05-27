import { z } from 'zod';

export const RepoSchema = z.object({
  id: z.string(),
  path: z.string(),
  kind: z.enum(['frontend', 'backend', 'infra']),
  languages: z.array(z.string()).default([]),
  codegraph: z.boolean().default(true),
  profile_override: z.string().optional(),
});

export const ManifestSchema = z.object({
  version: z.literal(1),
  org: z.string(),
  root: z.string(),
  strict_profile: z.boolean().default(false),
  env_map: z.record(z.string()).default({}),
  repos: z.array(RepoSchema).min(1),
});

export type RepoEntry = z.infer<typeof RepoSchema> & { absolutePath: string };
export type Manifest = z.infer<typeof ManifestSchema> & {
  rootPath: string;
  repos: Array<RepoEntry>;
};
