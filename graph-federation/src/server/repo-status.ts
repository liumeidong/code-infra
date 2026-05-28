import fs from 'fs';
import path from 'path';
import type { RepoEntry } from '../manifest/schema.js';
import { getFederationDir } from '../cli/commands/init.js';

export type RepoSyncStatus = 'ok' | 'warn' | 'error' | 'never';

export interface RepoStatusRow {
  repoId: string;
  status: RepoSyncStatus;
  pathExists: boolean;
  inLastSync: boolean;
}

export interface SyncLogEntry {
  at: string;
  repos: string[];
  nodes: number;
}

export function parseSyncLogLine(line: string): SyncLogEntry | undefined {
  const m = line.match(/^\[(.+?)\] repos=([^\s]+) nodes=(\d+)/);
  if (!m) return undefined;
  return {
    at: m[1],
    repos: m[2].split(',').filter(Boolean),
    nodes: Number(m[3]),
  };
}

export function readLastSyncEntry(manifestPath: string): SyncLogEntry | undefined {
  const logPath = path.join(getFederationDir(manifestPath), 'sync.log');
  if (!fs.existsSync(logPath)) return undefined;
  const lines = fs.readFileSync(logPath, 'utf8').trim().split('\n');
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const entry = parseSyncLogLine(lines[i]);
    if (entry) return entry;
  }
  return undefined;
}

export function buildRepoStatuses(input: {
  repos: RepoEntry[];
  lastSyncedRepos: string[];
  pathExists: (p: string) => boolean;
}): RepoStatusRow[] {
  const synced = new Set(input.lastSyncedRepos);
  return input.repos.map((repo) => {
    const exists = input.pathExists(repo.absolutePath);
    let status: RepoSyncStatus = 'never';
    if (!exists) status = 'error';
    else if (synced.has(repo.id)) status = 'ok';
    return {
      repoId: repo.id,
      status,
      pathExists: exists,
      inLastSync: synced.has(repo.id),
    };
  });
}
