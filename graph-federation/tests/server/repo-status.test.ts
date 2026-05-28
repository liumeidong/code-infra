import { describe, it, expect } from 'vitest';
import { parseSyncLogLine, buildRepoStatuses } from '../../src/server/repo-status.js';

describe('repo-status', () => {
  it('parses sync.log line', () => {
    const entry = parseSyncLogLine(
      '[2026-05-27T10:00:00.000Z] repos=order-service,payment-service nodes=42 staging_edges=10 linker=3 http=2 mq=1 grpc=0',
    );
    expect(entry?.repos).toEqual(['order-service', 'payment-service']);
  });

  it('marks missing path as error', () => {
    const statuses = buildRepoStatuses({
      repos: [
        { id: 'a', absolutePath: '/exists', kind: 'backend', languages: [], path: 'a', codegraph: true },
        { id: 'b', absolutePath: '/missing', kind: 'backend', languages: [], path: 'b', codegraph: true },
      ],
      lastSyncedRepos: ['a'],
      pathExists: (p) => p === '/exists',
    });
    expect(statuses.find((s) => s.repoId === 'a')?.status).toBe('ok');
    expect(statuses.find((s) => s.repoId === 'b')?.status).toBe('error');
  });
});
