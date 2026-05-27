import path from 'path';
import { findCodegraphDb } from '../codegraph/project.js';
import { listExtractors } from '../extractors/registry.js';
import type { ExtractResult, ExtractorPlugin, RepoProfile } from '../extractors/types.js';
import { runGraphifyDeep } from '../l3/graphify-runner.js';
import { parseRepoMarkdownDocs } from '../l3/markdown-parser.js';
import { loadManifest } from '../manifest/load.js';
import type { Manifest, RepoEntry } from '../manifest/schema.js';
import { needsProfiler, readRepoProfile, runProfiler } from '../profiler/stack-profiler.js';
import { projectRepoL1 } from './l1-projector.js';
import { mergeExtractResults } from './merge.js';
import { writeExtractedStaging } from './staging.js';

export type SyncLayer = 'code' | 'integration' | 'l3';

export interface PipelineOptions {
  manifestPath: string;
  repoId?: string;
  layer?: SyncLayer;
  dryRun?: boolean;
}

export interface RepoPipelineResult {
  repoId: string;
  nodes: number;
  edges: number;
  errors: number;
}

export interface PipelineResult {
  federationDir: string;
  reposSynced: RepoPipelineResult[];
  mergeSkipped: boolean;
}

function shouldRunCode(layer?: SyncLayer): boolean {
  return layer === undefined || layer === 'code';
}

function shouldRunIntegration(layer?: SyncLayer): boolean {
  return layer === undefined || layer === 'integration';
}

function shouldRunL3(layer?: SyncLayer): boolean {
  return layer === undefined || layer === 'l3';
}

export async function runRepoL3(
  repo: RepoEntry,
  federationRoot: string,
): Promise<ExtractResult> {
  const markdown = await parseRepoMarkdownDocs(repo.id, repo.absolutePath);
  const graphify = await runGraphifyDeep({
    repoId: repo.id,
    rootPath: repo.absolutePath,
    federationRoot,
  });
  return mergeExtractResults(markdown, graphify);
}

function getExtractorsForRepo(repo: RepoEntry, profile: RepoProfile): ExtractorPlugin[] {
  return listExtractors().filter((extractor) => {
    if (extractor.id === 'config-env') {
      return true;
    }
    if (!extractor.languages.some((lang) => repo.languages.includes(lang))) {
      return false;
    }
    const enabled = profile.extractors?.enabled;
    if (enabled && enabled.length > 0) {
      return enabled.includes(extractor.id);
    }
    return true;
  });
}

async function loadRepoProfile(federationRoot: string, repoId: string): Promise<RepoProfile> {
  const profile = await readRepoProfile(federationRoot, repoId);
  return profile ?? {};
}

async function ensureRepoProfile(
  repo: RepoEntry,
  federationRoot: string,
): Promise<void> {
  if (await needsProfiler(repo, federationRoot)) {
    await runProfiler(repo, { federationRoot });
  }
}

export async function extractRepoIntegration(
  repo: RepoEntry,
  profile: RepoProfile,
): Promise<ExtractResult> {
  const extractors = getExtractorsForRepo(repo, profile);
  const parts: ExtractResult[] = [];
  for (const extractor of extractors) {
    parts.push(await extractor.extract(repo.id, repo.absolutePath, profile));
  }
  return mergeExtractResults(...parts);
}

export async function runRepoPipeline(
  repo: RepoEntry,
  federationRoot: string,
  layer?: SyncLayer,
): Promise<ExtractResult> {
  if (shouldRunIntegration(layer)) {
    await ensureRepoProfile(repo, federationRoot);
  }
  const profile = await loadRepoProfile(federationRoot, repo.id);
  const parts: ExtractResult[] = [];

  if (shouldRunCode(layer) && repo.codegraph) {
    const dbPath = findCodegraphDb(repo.absolutePath);
    if (dbPath) {
      parts.push(await projectRepoL1(repo));
    }
  }

  if (shouldRunIntegration(layer)) {
    parts.push(await extractRepoIntegration(repo, profile));
  }

  if (shouldRunL3(layer)) {
    parts.push(await runRepoL3(repo, federationRoot));
  }

  return mergeExtractResults(...parts);
}

export async function runSyncPipeline(options: PipelineOptions): Promise<PipelineResult> {
  const manifest = loadManifest(options.manifestPath);
  const federationDir = path.join(manifest.rootPath, '.graph-federation');
  const repos = options.repoId
    ? manifest.repos.filter((repo): repo is RepoEntry => repo.id === options.repoId)
    : manifest.repos;

  if (options.repoId && repos.length === 0) {
    throw new Error(`Repo not found: ${options.repoId}`);
  }

  const reposSynced: RepoPipelineResult[] = [];

  for (const repo of repos) {
    const result = await runRepoPipeline(repo, federationDir, options.layer);
    if (!options.dryRun) {
      await writeExtractedStaging(repo.id, federationDir, result);
    }
    reposSynced.push({
      repoId: repo.id,
      nodes: result.nodes.length,
      edges: result.edges.length,
      errors: result.errors.length,
    });
  }

  return {
    federationDir,
    reposSynced,
    mergeSkipped: options.dryRun === true,
  };
}

export function getManifestFromPipeline(manifestPath: string): Manifest {
  return loadManifest(manifestPath);
}
