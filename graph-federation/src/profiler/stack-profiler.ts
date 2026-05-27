import fs from 'fs/promises';
import path from 'path';
import { listExtractors } from '../extractors/registry.js';
import type { RepoEntry } from '../manifest/schema.js';
import { RepoProfileSchema, type RepoProfile } from './profile-schema.js';
import { collectStackSignals, computeStackSignalHash } from './signals.js';

const LANGUAGE_TO_EXTRACTOR: Record<string, string> = {
  python: 'python-fastapi',
  typescript: 'typescript-nest',
  java: 'java-spring',
};

const VALID_EXTRACTOR_IDS = new Set(listExtractors().map((e) => e.id));

export interface LLMContext {
  repoId: string;
  hash: string;
  tree: string;
  lockfiles: string;
  languages: string[];
}

export interface ProfilerOptions {
  federationRoot: string;
  force?: boolean;
  callLLM?: (prompt: string, context: LLMContext) => Promise<unknown>;
}

export interface ProfilerResult {
  repoId: string;
  profilePath: string;
  profile: RepoProfile;
  skipped: boolean;
  source: 'default' | 'llm' | 'existing';
}

function getProfilePath(federationRoot: string, repoId: string): string {
  return path.join(federationRoot, 'repos', repoId, 'repo-profile.json');
}

export function buildDefaultProfile(repo: RepoEntry, stackSignalHash: string): RepoProfile {
  const enabled = new Set<string>(['config-env']);
  for (const lang of repo.languages) {
    const extractorId = LANGUAGE_TO_EXTRACTOR[lang];
    if (extractorId) {
      enabled.add(extractorId);
    }
  }

  return {
    repo_id: repo.id,
    stack_signal_hash: stackSignalHash,
    extractors: { enabled: [...enabled] },
    confidence: 'inferred',
    profiled_at: new Date().toISOString(),
  };
}

function sanitizeExtractors(profile: RepoProfile): RepoProfile {
  const enabled = profile.extractors?.enabled?.filter((id) => {
    if (VALID_EXTRACTOR_IDS.has(id)) {
      return true;
    }
    console.warn(`[profiler] dropping unknown extractor id: ${id}`);
    return false;
  });
  const disabled = profile.extractors?.disabled?.filter((id) => VALID_EXTRACTOR_IDS.has(id));

  return {
    ...profile,
    extractors: {
      enabled,
      disabled,
    },
  };
}

function buildLLMPrompt(context: LLMContext): string {
  return [
    'Analyze this repository stack and return a JSON repo-profile.',
    `repo_id: ${context.repoId}`,
    `languages: ${context.languages.join(', ')}`,
    `stack_signal_hash: ${context.hash}`,
    '',
    'Valid extractor ids:',
    [...VALID_EXTRACTOR_IDS].join(', '),
    '',
    'Return JSON with: repo_id, extractors.enabled, extractors.disabled (optional),',
    'patterns (optional), env_map_suggestions (optional), confidence ("inferred").',
    '',
    'Lockfiles:',
    context.lockfiles || '(none)',
    '',
    'Directory tree (depth 2):',
    context.tree || '(empty)',
  ].join('\n');
}

async function defaultCallLLM(prompt: string, context: LLMContext): Promise<unknown> {
  const endpoint = process.env.GRAPH_FEDERATION_LLM_ENDPOINT;
  if (!endpoint) {
    throw new Error('GRAPH_FEDERATION_LLM_ENDPOINT not set');
  }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const apiKey = process.env.GRAPH_FEDERATION_LLM_API_KEY;
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({ prompt, context }),
  });

  if (!response.ok) {
    throw new Error(`LLM request failed: ${response.status} ${response.statusText}`);
  }

  const text = await response.text();
  try {
    return JSON.parse(text) as unknown;
  } catch {
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      throw new Error('LLM response is not valid JSON');
    }
    return JSON.parse(jsonMatch[0]) as unknown;
  }
}

async function loadProfile(profilePath: string): Promise<RepoProfile | null> {
  try {
    const raw = await fs.readFile(profilePath, 'utf-8');
    const parsed = JSON.parse(raw) as unknown;
    const result = RepoProfileSchema.safeParse(parsed);
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

async function writeProfile(profilePath: string, profile: RepoProfile): Promise<void> {
  await fs.mkdir(path.dirname(profilePath), { recursive: true });
  await fs.writeFile(profilePath, JSON.stringify(profile, null, 2));
}

export async function needsProfiler(
  repo: RepoEntry,
  federationRoot: string,
): Promise<boolean> {
  const hash = await computeStackSignalHash(repo.absolutePath);
  const existing = await loadProfile(getProfilePath(federationRoot, repo.id));
  return !existing || existing.stack_signal_hash !== hash;
}

export async function runProfiler(
  repo: RepoEntry,
  options: ProfilerOptions,
): Promise<ProfilerResult> {
  const profilePath = getProfilePath(options.federationRoot, repo.id);
  const signals = await collectStackSignals(repo.absolutePath);
  const existing = await loadProfile(profilePath);

  if (!options.force && existing && existing.stack_signal_hash === signals.hash) {
    return {
      repoId: repo.id,
      profilePath,
      profile: existing,
      skipped: true,
      source: 'existing',
    };
  }

  const llmEndpoint = process.env.GRAPH_FEDERATION_LLM_ENDPOINT;
  const callLLM = options.callLLM ?? defaultCallLLM;
  let profile: RepoProfile | null = null;
  let source: ProfilerResult['source'] = 'default';

  if (llmEndpoint || options.callLLM) {
    const context: LLMContext = {
      repoId: repo.id,
      hash: signals.hash,
      tree: signals.tree,
      lockfiles: signals.lockfiles,
      languages: repo.languages,
    };
    const prompt = buildLLMPrompt(context);

    try {
      const raw = await callLLM(prompt, context);
      const parsed = RepoProfileSchema.safeParse({
        ...(typeof raw === 'object' && raw !== null ? raw : {}),
        repo_id: repo.id,
        stack_signal_hash: signals.hash,
        profiled_at: new Date().toISOString(),
      });
      if (parsed.success) {
        profile = sanitizeExtractors(parsed.data);
        source = 'llm';
      }
    } catch (err) {
      console.warn(
        `[profiler] LLM profiling failed for ${repo.id}, using default:`,
        err instanceof Error ? err.message : err,
      );
    }
  }

  if (!profile) {
    profile = buildDefaultProfile(repo, signals.hash);
    source = 'default';
  }

  await writeProfile(profilePath, profile);

  return {
    repoId: repo.id,
    profilePath,
    profile,
    skipped: false,
    source,
  };
}

export async function readRepoProfile(
  federationRoot: string,
  repoId: string,
): Promise<RepoProfile | null> {
  return loadProfile(getProfilePath(federationRoot, repoId));
}

export async function confirmRepoProfile(
  federationRoot: string,
  repoId: string,
): Promise<RepoProfile> {
  const profilePath = getProfilePath(federationRoot, repoId);
  const existing = await loadProfile(profilePath);
  if (!existing) {
    throw new Error(`No profile found for repo: ${repoId}`);
  }

  const confirmed: RepoProfile = {
    ...existing,
    confidence: 'extracted',
  };
  await writeProfile(profilePath, confirmed);
  return confirmed;
}
