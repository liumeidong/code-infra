import fs from 'fs/promises';
import path from 'path';
import type { ExtractResult } from '../extractors/types.js';

export async function writeExtractedStaging(
  repoId: string,
  federationRoot: string,
  result: ExtractResult,
): Promise<string> {
  const outDir = path.join(federationRoot, 'staging', repoId);
  await fs.mkdir(outDir, { recursive: true });
  const outPath = path.join(outDir, 'extracted.json');
  await fs.writeFile(outPath, JSON.stringify(result, null, 2), 'utf-8');
  return outPath;
}
