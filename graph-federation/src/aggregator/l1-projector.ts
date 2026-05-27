import { findCodegraphDb, projectCodegraph } from '../codegraph/project.js';
import type { ExtractResult } from '../extractors/types.js';
import type { RepoEntry } from '../manifest/schema.js';

export async function projectRepoL1(repo: RepoEntry): Promise<ExtractResult> {
  const dbPath = findCodegraphDb(repo.absolutePath);
  if (!dbPath) {
    return {
      nodes: [],
      edges: [],
      errors: [{ file: '.codegraph', message: 'CodeGraph database not found' }],
    };
  }

  return projectCodegraph(repo.id, dbPath);
}
