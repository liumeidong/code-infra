import { getFederationDir } from './init.js';
import { loadManifest } from '../../manifest/load.js';
import type { RepoEntry } from '../../manifest/schema.js';
import {
  confirmRepoProfile,
  readRepoProfile,
  runProfiler,
  type ProfilerResult,
} from '../../profiler/stack-profiler.js';

export interface ProfileShowOptions {
  manifestPath: string;
  repoId: string;
}

export interface ProfileRefreshOptions {
  manifestPath: string;
  repoId: string;
}

export interface ProfileConfirmOptions {
  manifestPath: string;
  repoId: string;
}

export interface ProfileShowResult {
  repoId: string;
  profilePath: string;
  profile: Awaited<ReturnType<typeof readRepoProfile>>;
}

export async function runProfileShow(options: ProfileShowOptions): Promise<ProfileShowResult> {
  const manifest = loadManifest(options.manifestPath);
  const repo = manifest.repos.find((entry): entry is RepoEntry => entry.id === options.repoId);
  if (!repo) {
    throw new Error(`Repo not found: ${options.repoId}`);
  }

  const federationRoot = getFederationDir(options.manifestPath);
  const profile = await readRepoProfile(federationRoot, repo.id);
  const profilePath = `${federationRoot}/repos/${repo.id}/repo-profile.json`;

  return { repoId: repo.id, profilePath, profile };
}

export async function runProfileRefresh(options: ProfileRefreshOptions): Promise<ProfilerResult> {
  const manifest = loadManifest(options.manifestPath);
  const repo = manifest.repos.find((entry): entry is RepoEntry => entry.id === options.repoId);
  if (!repo) {
    throw new Error(`Repo not found: ${options.repoId}`);
  }

  const federationRoot = getFederationDir(options.manifestPath);
  return runProfiler(repo, { federationRoot, force: true });
}

export async function runProfileConfirm(options: ProfileConfirmOptions) {
  const manifest = loadManifest(options.manifestPath);
  const repo = manifest.repos.find((entry): entry is RepoEntry => entry.id === options.repoId);
  if (!repo) {
    throw new Error(`Repo not found: ${options.repoId}`);
  }

  const federationRoot = getFederationDir(options.manifestPath);
  const profile = await confirmRepoProfile(federationRoot, repo.id);
  return { repoId: repo.id, profile };
}
