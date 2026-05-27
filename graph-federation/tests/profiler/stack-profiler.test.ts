import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';
import { loadManifest } from '../../src/manifest/load.js';
import { computeStackSignalHash } from '../../src/profiler/signals.js';
import {
  buildDefaultProfile,
  confirmRepoProfile,
  needsProfiler,
  readRepoProfile,
  runProfiler,
} from '../../src/profiler/stack-profiler.js';
import { RepoProfileSchema } from '../../src/profiler/profile-schema.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE_ROOT = path.join(__dirname, '../../fixtures/polyrepo-mini');

describe('stack-profiler', () => {
  let tmpDir: string;
  let federationRoot: string;
  let previousLlmEndpoint: string | undefined;

  beforeEach(() => {
    previousLlmEndpoint = process.env.GRAPH_FEDERATION_LLM_ENDPOINT;
    delete process.env.GRAPH_FEDERATION_LLM_ENDPOINT;
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-profiler-'));
    federationRoot = path.join(tmpDir, '.graph-federation');
    fs.mkdirSync(federationRoot, { recursive: true });
  });

  afterEach(() => {
    if (previousLlmEndpoint === undefined) {
      delete process.env.GRAPH_FEDERATION_LLM_ENDPOINT;
    } else {
      process.env.GRAPH_FEDERATION_LLM_ENDPOINT = previousLlmEndpoint;
    }
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  function repoEntry(id: string) {
    const manifest = loadManifest(path.join(FIXTURE_ROOT, 'manifest.yaml'));
    const repo = manifest.repos.find((entry) => entry.id === id);
    if (!repo) {
      throw new Error(`missing fixture repo: ${id}`);
    }
    return repo;
  }

  it('computeStackSignalHash is stable for the same repo tree', async () => {
    const repo = repoEntry('order-service');
    const first = await computeStackSignalHash(repo.absolutePath);
    const second = await computeStackSignalHash(repo.absolutePath);
    expect(first).toBe(second);
    expect(first).toMatch(/^[a-f0-9]{64}$/);
  });

  it('writes default profile from languages when no LLM endpoint is set', async () => {
    const repo = repoEntry('order-service');
    const result = await runProfiler(repo, { federationRoot });

    expect(result.skipped).toBe(false);
    expect(result.source).toBe('default');
    expect(result.profile).toEqual(
      expect.objectContaining({
        repo_id: 'order-service',
        confidence: 'inferred',
        extractors: { enabled: ['config-env', 'python-fastapi'] },
      }),
    );

    const profilePath = path.join(federationRoot, 'repos', 'order-service', 'repo-profile.json');
    expect(fs.existsSync(profilePath)).toBe(true);
    expect(RepoProfileSchema.safeParse(result.profile).success).toBe(true);
  });

  it('maps typescript and java languages to default extractors', () => {
    const tsRepo = repoEntry('web-frontend');
    const javaRepo = repoEntry('payment-service');

    expect(buildDefaultProfile(tsRepo, 'abc').extractors?.enabled).toEqual([
      'config-env',
      'typescript-nest',
    ]);
    expect(buildDefaultProfile(javaRepo, 'abc').extractors?.enabled).toEqual([
      'config-env',
      'java-spring',
    ]);
  });

  it('uses mock LLM response when provided and valid', async () => {
    const repo = repoEntry('order-service');
    const callLLM = vi.fn(async () => ({
      repo_id: 'order-service',
      extractors: { enabled: ['python-fastapi', 'config-env'] },
      confidence: 'inferred',
      patterns: { http_client: ['custom-client'] },
    }));

    const result = await runProfiler(repo, { federationRoot, callLLM });

    expect(callLLM).toHaveBeenCalledOnce();
    expect(result.source).toBe('llm');
    expect(result.profile.patterns).toEqual({ http_client: ['custom-client'] });
  });

  it('falls back to default profile when LLM call fails', async () => {
    const repo = repoEntry('order-service');
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const result = await runProfiler(repo, {
      federationRoot,
      callLLM: async () => {
        throw new Error('bad json');
      },
    });

    expect(result.source).toBe('default');
    expect(result.profile.extractors?.enabled).toEqual(['config-env', 'python-fastapi']);
    warnSpy.mockRestore();
  });

  it('skips profiler when stack signal hash is unchanged', async () => {
    const repo = repoEntry('order-service');
    const first = await runProfiler(repo, { federationRoot });
    const second = await runProfiler(repo, { federationRoot });

    expect(first.skipped).toBe(false);
    expect(second.skipped).toBe(true);
    expect(second.source).toBe('existing');
  });

  it('needsProfiler is true until a profile exists for the current hash', async () => {
    const repo = repoEntry('order-service');
    expect(await needsProfiler(repo, federationRoot)).toBe(true);

    await runProfiler(repo, { federationRoot });
    expect(await needsProfiler(repo, federationRoot)).toBe(false);
  });

  it('confirm sets confidence to extracted', async () => {
    const repo = repoEntry('order-service');
    await runProfiler(repo, { federationRoot });

    const confirmed = await confirmRepoProfile(federationRoot, repo.id);
    expect(confirmed.confidence).toBe('extracted');

    const loaded = await readRepoProfile(federationRoot, repo.id);
    expect(loaded?.confidence).toBe('extracted');
  });
});
