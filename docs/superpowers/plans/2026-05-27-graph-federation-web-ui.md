# Graph Federation Web UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add `graph-federation serve` — a local-only Web UI for service-level graph visualization and full manifest/repo management, reusing existing CLI query/sync logic.

**Architecture:** Node `http` server on `127.0.0.1` serves REST API + Vite-built React SPA. New read queries (`topology`, `repo-subgraph`) and `saveManifest` extend Phase A modules; frontend uses React Query with manual refresh.

**Tech Stack:** TypeScript, Node `http`, React 18, Vite, React Router, TanStack Query, Cytoscape.js, Vitest (existing)

**Spec:** `docs/superpowers/specs/2026-05-27-graph-federation-web-ui-design.md`

---

## File Structure

```
graph-federation/
├── package.json                          # MODIFY: web deps + build:web script
├── src/
│   ├── index.ts                          # MODIFY: register serve command
│   ├── manifest/
│   │   └── save.ts                       # CREATE
│   ├── query/
│   │   ├── topology.ts                   # CREATE
│   │   ├── topology-types.ts             # CREATE: node type whitelist
│   │   └── repo-subgraph.ts              # CREATE
│   ├── server/
│   │   ├── context.ts                    # CREATE
│   │   ├── routes.ts                     # CREATE
│   │   ├── static.ts                     # CREATE
│   │   └── repo-status.ts                # CREATE
│   └── cli/commands/
│       └── serve.ts                      # CREATE
├── web/
│   ├── index.html                        # CREATE
│   ├── vite.config.ts                    # CREATE
│   ├── tsconfig.json                     # CREATE
│   └── src/
│       ├── main.tsx                      # CREATE
│       ├── App.tsx                       # CREATE
│       ├── api/client.ts                 # CREATE
│       ├── components/
│       │   ├── Layout.tsx                # CREATE
│       │   ├── Header.tsx                # CREATE
│       │   ├── GraphCanvas.tsx           # CREATE
│       │   └── RepoForm.tsx              # CREATE
│       └── pages/
│           ├── OverviewPage.tsx          # CREATE
│           ├── GraphPage.tsx             # CREATE
│           ├── ReposPage.tsx             # CREATE
│           └── SettingsPage.tsx          # CREATE
└── tests/
    ├── manifest-save.test.ts             # CREATE
    ├── query/topology.test.ts            # CREATE
    ├── query/repo-subgraph.test.ts       # CREATE
    ├── server/repo-status.test.ts        # CREATE
    └── integration/serve-mini.test.ts    # CREATE
```

---

## Task 1: saveManifest

**Files:**
- Create: `graph-federation/src/manifest/save.ts`
- Create: `graph-federation/tests/manifest-save.test.ts`

- [ ] **Step 1: Write the failing test**

```typescript
// tests/manifest-save.test.ts
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { parse } from 'yaml';
import { saveManifest } from '../src/manifest/save.js';
import { loadManifest } from '../src/manifest/load.js';

describe('saveManifest', () => {
  let tmpDir: string;

  afterEach(() => {
    if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('writes manifest atomically and reloads', () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-save-'));
    const manifestPath = path.join(tmpDir, 'manifest.yaml');
    fs.writeFileSync(
      manifestPath,
      `version: 1\norg: test\nroot: .\nrepos:\n  - id: svc-a\n    path: svc-a\n    kind: backend\n    languages: [python]\n`,
    );

    saveManifest(manifestPath, {
      version: 1,
      org: 'test-updated',
      root: '.',
      strict_profile: false,
      env_map: { API_URL: 'svc-a' },
      repos: [
        { id: 'svc-a', path: 'svc-a', kind: 'backend', languages: ['python'], codegraph: true },
        { id: 'svc-b', path: 'svc-b', kind: 'backend', languages: ['java'], codegraph: true },
      ],
    });

    const raw = parse(fs.readFileSync(manifestPath, 'utf8')) as { org: string; repos: unknown[] };
    expect(raw.org).toBe('test-updated');
    expect(raw.repos).toHaveLength(2);

    const loaded = loadManifest(manifestPath);
    expect(loaded.org).toBe('test-updated');
    expect(loaded.env_map.API_URL).toBe('svc-a');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd graph-federation && npm test -- tests/manifest-save.test.ts`
Expected: FAIL — cannot find module `../src/manifest/save.js`

- [ ] **Step 3: Implement saveManifest**

```typescript
// src/manifest/save.ts
import fs from 'fs';
import path from 'path';
import { stringify } from 'yaml';
import { ManifestSchema, type Manifest } from './schema.js';

export type ManifestWriteInput = {
  version: 1;
  org: string;
  root: string;
  strict_profile?: boolean;
  env_map?: Record<string, string>;
  repos: Array<{
    id: string;
    path: string;
    kind: 'frontend' | 'backend' | 'infra';
    languages: string[];
    codegraph?: boolean;
    profile_override?: string;
  }>;
};

export function saveManifest(manifestPath: string, input: ManifestWriteInput): void {
  const parsed = ManifestSchema.parse(input);
  const absolute = path.isAbsolute(manifestPath)
    ? manifestPath
    : path.resolve(process.cwd(), manifestPath);
  const tmpPath = `${absolute}.tmp`;
  const yaml = stringify(parsed);
  fs.writeFileSync(tmpPath, yaml, 'utf8');
  fs.renameSync(tmpPath, absolute);
}

export function manifestToWriteInput(manifest: Manifest): ManifestWriteInput {
  return {
    version: manifest.version,
    org: manifest.org,
    root: manifest.root,
    strict_profile: manifest.strict_profile,
    env_map: manifest.env_map,
    repos: manifest.repos.map((repo) => ({
      id: repo.id,
      path: repo.path,
      kind: repo.kind,
      languages: repo.languages,
      codegraph: repo.codegraph,
      profile_override: repo.profile_override,
    })),
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd graph-federation && npm test -- tests/manifest-save.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add graph-federation/src/manifest/save.ts graph-federation/tests/manifest-save.test.ts
git commit -m "feat(web): add atomic saveManifest for UI manifest editing"
```

---

## Task 2: Topology query

**Files:**
- Create: `graph-federation/src/query/topology-types.ts`
- Create: `graph-federation/src/query/topology.ts`
- Create: `graph-federation/tests/query/topology.test.ts`

- [ ] **Step 1: Write topology type whitelist**

```typescript
// src/query/topology-types.ts
export const TOPOLOGY_NODE_TYPES = new Set([
  'service',
  'db',
  'cache',
  'redis',
  'mq_topic',
  'gateway',
  'http_route',
  'http_client',
  'mq_publisher',
  'mq_subscriber',
  'grpc_client',
  'grpc_service',
  'doc',
  'concept',
]);

export const REPO_SUBGRAPH_NODE_TYPES = new Set([
  'symbol',
  'file',
  'http_route',
  'http_client',
  'mq_publisher',
  'mq_subscriber',
  'grpc_client',
  'grpc_service',
  'defines_route',
]);

export function isTopologyNodeType(type: string): boolean {
  return TOPOLOGY_NODE_TYPES.has(type);
}

export function nodeLabel(node: { id: string; type: string; props: Record<string, unknown> }): string {
  const name = node.props.name ?? node.props.label ?? node.props.path;
  if (typeof name === 'string' && name.length > 0) return name;
  const short = node.id.split('::').pop() ?? node.id;
  return short;
}
```

- [ ] **Step 2: Write failing topology test**

Use `seedSyncedDb` pattern from `tests/mcp/tools.test.ts`. Assert:
- `nodes.every(n => TOPOLOGY_NODE_TYPES.has(n.type) || n.type === 'service')` — no `symbol`
- `stats.nodeCount > 0`
- at least one edge with `confidence`

```typescript
// tests/query/topology.test.ts
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';
import { runInit } from '../../src/cli/commands/init.js';
import { runSync } from '../../src/cli/commands/sync.js';
import { federationTopologyFromDbPath } from '../../src/query/topology.js';
import { getFederationDir } from '../../src/cli/commands/init.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE_ROOT = path.join(__dirname, '../../fixtures/polyrepo-mini');

describe('federationTopologyFromDbPath', () => {
  let tmpDir: string;
  let manifestPath: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-topo-'));
    fs.cpSync(FIXTURE_ROOT, tmpDir, { recursive: true });
    manifestPath = path.join(tmpDir, 'manifest.yaml');
    runInit({ manifestPath });
    await runSync({ manifestPath });
  });

  afterEach(() => {
    if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('returns service-level nodes without symbols', () => {
    const dbPath = path.join(getFederationDir(manifestPath), 'federation.db');
    const result = federationTopologyFromDbPath(dbPath);
    expect(result.nodes.length).toBeGreaterThan(0);
    expect(result.nodes.some((n) => n.type === 'service')).toBe(true);
    expect(result.nodes.some((n) => n.type === 'symbol')).toBe(false);
    expect(result.stats.ambiguousEdges).toBeGreaterThanOrEqual(0);
  });
});
```

- [ ] **Step 3: Run test — expect FAIL**

Run: `cd graph-federation && npm test -- tests/query/topology.test.ts`

- [ ] **Step 4: Implement topology query**

```typescript
// src/query/topology.ts
import { openQueryDb } from './shared.js';
import { isTopologyNodeType, nodeLabel } from './topology-types.js';

export interface TopologyNode {
  id: string;
  type: string;
  repoId?: string;
  layer: string;
  label: string;
  props: Record<string, unknown>;
}

export interface TopologyEdge {
  id: string;
  type: string;
  src: string;
  dst: string;
  confidence: string;
  score: number;
}

export interface TopologyResponse {
  nodes: TopologyNode[];
  edges: TopologyEdge[];
  stats: { nodeCount: number; edgeCount: number; ambiguousEdges: number };
}

export function federationTopologyFromDbPath(dbPath: string): TopologyResponse {
  const db = openQueryDb(dbPath);
  try {
    const allNodes = db.getAllNodes();
    const nodeMap = new Map<string, TopologyNode>();

    for (const node of allNodes) {
      if (!isTopologyNodeType(node.type)) continue;
      nodeMap.set(node.id, {
        id: node.id,
        type: node.type,
        repoId: node.repoId ?? undefined,
        layer: String(node.layer),
        label: nodeLabel(node),
        props: node.props,
      });
    }

    const edges: TopologyEdge[] = [];
    let ambiguousEdges = 0;

    for (const edge of db.getAllEdges()) {
      const srcIn = nodeMap.has(edge.src);
      const dstIn = nodeMap.has(edge.dst);
      if (!srcIn && !dstIn) continue;
      if (!srcIn || !dstIn) {
        const otherId = srcIn ? edge.dst : edge.src;
        const other = db.getNode(otherId);
        if (!other || !isTopologyNodeType(other.type)) continue;
        nodeMap.set(other.id, {
          id: other.id,
          type: other.type,
          repoId: other.repoId ?? undefined,
          layer: String(other.layer),
          label: nodeLabel(other),
          props: other.props,
        });
      }
      if (!nodeMap.has(edge.src) || !nodeMap.has(edge.dst)) continue;
      if (edge.confidence === 'ambiguous') ambiguousEdges += 1;
      edges.push({
        id: edge.id,
        type: edge.type,
        src: edge.src,
        dst: edge.dst,
        confidence: edge.confidence,
        score: edge.score,
      });
    }

    const nodes = [...nodeMap.values()];
    return {
      nodes,
      edges,
      stats: { nodeCount: nodes.length, edgeCount: edges.length, ambiguousEdges },
    };
  } finally {
    db.close();
  }
}
```

- [ ] **Step 5: Run test — expect PASS**

- [ ] **Step 6: Commit**

```bash
git add graph-federation/src/query/topology-types.ts graph-federation/src/query/topology.ts graph-federation/tests/query/topology.test.ts
git commit -m "feat(web): add service-level topology query"
```

---

## Task 3: Repo subgraph query

**Files:**
- Create: `graph-federation/src/query/repo-subgraph.ts`
- Create: `graph-federation/tests/query/repo-subgraph.test.ts`

- [ ] **Step 1: Write failing test**

```typescript
// tests/query/repo-subgraph.test.ts
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';
import { runInit } from '../../src/cli/commands/init.js';
import { runSync } from '../../src/cli/commands/sync.js';
import { federationRepoSubgraphFromDbPath } from '../../src/query/repo-subgraph.js';
import { getFederationDir } from '../../src/cli/commands/init.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE_ROOT = path.join(__dirname, '../../fixtures/polyrepo-mini');

describe('federationRepoSubgraphFromDbPath', () => {
  let tmpDir: string;
  let manifestPath: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-sub-'));
    fs.cpSync(FIXTURE_ROOT, tmpDir, { recursive: true });
    manifestPath = path.join(tmpDir, 'manifest.yaml');
    runInit({ manifestPath });
    await runSync({ manifestPath });
  });

  afterEach(() => {
    if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('returns L1/L2 nodes for a repo', () => {
    const dbPath = path.join(getFederationDir(manifestPath), 'federation.db');
    const result = federationRepoSubgraphFromDbPath(dbPath, 'order-service');
    expect(result.nodes.length).toBeGreaterThan(0);
    expect(result.nodes.every((n) => n.id.startsWith('order-service::'))).toBe(true);
  });

  it('returns empty with reason when repo unknown', () => {
    const dbPath = path.join(getFederationDir(manifestPath), 'federation.db');
    const result = federationRepoSubgraphFromDbPath(dbPath, 'missing');
    expect(result.nodes).toHaveLength(0);
    expect(result.reason).toBe('repo_not_found');
  });
});
```

- [ ] **Step 2: Run test — expect FAIL**

- [ ] **Step 3: Implement repo-subgraph**

```typescript
// src/query/repo-subgraph.ts
import { openQueryDb } from './shared.js';
import { REPO_SUBGRAPH_NODE_TYPES, nodeLabel } from './topology-types.js';
import type { TopologyNode, TopologyEdge, TopologyResponse } from './topology.js';

export interface RepoSubgraphResponse extends TopologyResponse {
  reason?: 'no_l1_data' | 'repo_not_found';
}

export function federationRepoSubgraphFromDbPath(
  dbPath: string,
  repoId: string,
): RepoSubgraphResponse {
  const db = openQueryDb(dbPath);
  try {
    const prefix = `${repoId}::`;
    const nodes: TopologyNode[] = [];
    for (const node of db.getAllNodes()) {
      if (!node.id.startsWith(prefix)) continue;
      if (!REPO_SUBGRAPH_NODE_TYPES.has(node.type)) continue;
      nodes.push({
        id: node.id,
        type: node.type,
        repoId: node.repoId ?? repoId,
        layer: String(node.layer),
        label: nodeLabel(node),
        props: node.props,
      });
    }

    if (nodes.length === 0) {
      const hasService = db.getNode(`${repoId}::svc:${repoId}`);
      return {
        nodes: [],
        edges: [],
        stats: { nodeCount: 0, edgeCount: 0, ambiguousEdges: 0 },
        reason: hasService ? 'no_l1_data' : 'repo_not_found',
      };
    }

    const idSet = new Set(nodes.map((n) => n.id));
    const edges: TopologyEdge[] = [];
    let ambiguousEdges = 0;

    for (const edge of db.getAllEdges()) {
      if (!idSet.has(edge.src) || !idSet.has(edge.dst)) continue;
      if (edge.confidence === 'ambiguous') ambiguousEdges += 1;
      edges.push({
        id: edge.id,
        type: edge.type,
        src: edge.src,
        dst: edge.dst,
        confidence: edge.confidence,
        score: edge.score,
      });
    }

    return {
      nodes,
      edges,
      stats: { nodeCount: nodes.length, edgeCount: edges.length, ambiguousEdges },
    };
  } finally {
    db.close();
  }
}
```

- [ ] **Step 4: Run test — expect PASS**

- [ ] **Step 5: Commit**

```bash
git add graph-federation/src/query/repo-subgraph.ts graph-federation/tests/query/repo-subgraph.test.ts
git commit -m "feat(web): add per-repo subgraph query for drill-down"
```

---

## Task 4: Repo status + sync log parser

**Files:**
- Create: `graph-federation/src/server/repo-status.ts`
- Create: `graph-federation/tests/server/repo-status.test.ts`

- [ ] **Step 1: Write failing test**

```typescript
// tests/server/repo-status.test.ts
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
```

- [ ] **Step 2: Run test — expect FAIL**

- [ ] **Step 3: Implement repo-status**

```typescript
// src/server/repo-status.ts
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
```

- [ ] **Step 4: Run test — expect PASS**

- [ ] **Step 5: Commit**

---

## Task 5: HTTP server + REST routes

**Files:**
- Create: `graph-federation/src/server/context.ts`
- Create: `graph-federation/src/server/static.ts`
- Create: `graph-federation/src/server/routes.ts`
- Create: `graph-federation/tests/integration/serve-mini.test.ts`

- [ ] **Step 1: Create server context**

```typescript
// src/server/context.ts
export interface ServerContext {
  manifestPath: string;
  webRoot: string;
  port: number;
}
```

- [ ] **Step 2: Write failing integration test for GET /api/meta and /api/graph/topology**

```typescript
// tests/integration/serve-mini.test.ts
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';
import { runInit } from '../../src/cli/commands/init.js';
import { runSync } from '../../src/cli/commands/sync.js';
import { startServer } from '../../src/server/routes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE_ROOT = path.join(__dirname, '../../fixtures/polyrepo-mini');

describe('serve API', () => {
  let tmpDir: string;
  let manifestPath: string;
  let close: () => void;
  let baseUrl: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-serve-'));
    fs.cpSync(FIXTURE_ROOT, tmpDir, { recursive: true });
    manifestPath = path.join(tmpDir, 'manifest.yaml');
    runInit({ manifestPath });
    await runSync({ manifestPath });
    const started = await startServer({
      manifestPath,
      webRoot: path.join(__dirname, '../../dist/web'),
      port: 0,
    });
    close = started.close;
    baseUrl = started.url;
  });

  afterEach(() => {
    close?.();
    if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('GET /api/meta returns org', async () => {
    const res = await fetch(`${baseUrl}/api/meta`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { org: string; ready: boolean };
    expect(body.org).toBe('mini');
    expect(body.ready).toBe(true);
  });

  it('GET /api/graph/topology returns nodes', async () => {
    const res = await fetch(`${baseUrl}/api/graph/topology`);
    const body = (await res.json()) as { nodes: unknown[] };
    expect(body.nodes.length).toBeGreaterThan(0);
  });
});
```

- [ ] **Step 3: Run test — expect FAIL**

- [ ] **Step 4: Implement routes.ts**

Implement:
- `startServer(ctx)` → `{ url, close }` using `node:http`, listen on `127.0.0.1`, port `0` for tests or configured port
- JSON helpers: `sendJson(res, status, body)`, `readJsonBody<T>(req)`
- Route table matching spec §5 paths, delegating to existing handlers:
  - `runStatus`, `loadManifest`, `saveManifest`, `runInit`, `runSync`
  - `federationTopologyFromDbPath`, `federationRepoSubgraphFromDbPath`
  - `runQueryImpact`, etc. from `cli/commands/query.ts`
  - `handleFederationExplain` logic from `mcp/tools.ts`
  - `readLastSyncEntry`, `buildRepoStatuses` for `/api/status`
- CORS not needed (same origin)
- `OPTIONS` → 204
- Unknown `/api/*` → 404 JSON
- Non-API → `serveStatic` from `static.ts` (fallback `index.html` for SPA)

Key snippet for db path:

```typescript
import path from 'path';
import { getFederationDir } from '../cli/commands/init.js';

function dbPath(ctx: ServerContext): string {
  return path.join(getFederationDir(ctx.manifestPath), 'federation.db');
}
```

- [ ] **Step 5: Implement static.ts**

```typescript
// src/server/static.ts
import fs from 'fs';
import path from 'path';

const MIME: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
};

export function serveStatic(webRoot: string, urlPath: string): { status: number; headers: Record<string, string>; body?: Buffer } {
  const safe = urlPath === '/' ? '/index.html' : urlPath;
  const filePath = path.join(webRoot, safe);
  if (!filePath.startsWith(webRoot)) return { status: 403, headers: { 'Content-Type': 'text/plain' } };
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    const index = path.join(webRoot, 'index.html');
    if (fs.existsSync(index)) {
      return { status: 200, headers: { 'Content-Type': 'text/html' }, body: fs.readFileSync(index) };
    }
    return { status: 404, headers: { 'Content-Type': 'text/plain' } };
  }
  const ext = path.extname(filePath);
  return {
    status: 200,
    headers: { 'Content-Type': MIME[ext] ?? 'application/octet-stream' },
    body: fs.readFileSync(filePath),
  };
}
```

- [ ] **Step 6: Run integration test — expect PASS**

Run: `cd graph-federation && npm test -- tests/integration/serve-mini.test.ts`

- [ ] **Step 7: Commit**

---

## Task 6: serve CLI command

**Files:**
- Create: `graph-federation/src/cli/commands/serve.ts`
- Modify: `graph-federation/src/index.ts`

- [ ] **Step 1: Add serve command**

```typescript
// src/cli/commands/serve.ts
import path from 'path';
import { fileURLToPath } from 'url';
import { startServer } from '../../server/routes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface ServeOptions {
  manifestPath: string;
  port?: number;
}

export async function runServe(options: ServeOptions): Promise<void> {
  const webRoot = path.join(__dirname, '../../../dist/web');
  const port = options.port ?? 9473;
  const { url } = await startServer({
    manifestPath: options.manifestPath,
    webRoot,
    port,
  });
  console.log(`Graph Federation UI: ${url}`);
  console.log('Press Ctrl+C to stop');
}
```

- [ ] **Step 2: Register in index.ts**

```typescript
import { runServe } from './cli/commands/serve.js';

program
  .command('serve')
  .description('Start local Web UI (127.0.0.1 only)')
  .requiredOption('--manifest <path>', 'Path to manifest.yaml')
  .option('--port <n>', 'Port', '9473')
  .action(async (options: { manifest: string; port: string }) => {
    await runServe({ manifestPath: options.manifest, port: Number(options.port) });
  });
```

- [ ] **Step 3: Build and smoke test**

Run:
```bash
cd graph-federation
npm run build
node dist/index.js serve --manifest fixtures/polyrepo-mini/manifest.yaml --port 9473
```
Expected: prints URL; `curl http://127.0.0.1:9473/api/meta` returns JSON (may fail until web built — OK for API-only smoke)

- [ ] **Step 4: Commit**

---

## Task 7: Web scaffold (Vite + React)

**Files:**
- Create: `graph-federation/web/index.html`
- Create: `graph-federation/web/vite.config.ts`
- Create: `graph-federation/web/tsconfig.json`
- Create: `graph-federation/web/src/main.tsx`
- Create: `graph-federation/web/src/App.tsx`
- Modify: `graph-federation/package.json`

- [ ] **Step 1: Add dependencies**

```json
{
  "dependencies": {
    "@tanstack/react-query": "^5.60.0",
    "cytoscape": "^3.30.0",
    "react": "^18.3.0",
    "react-dom": "^18.3.0",
    "react-router-dom": "^6.28.0"
  },
  "devDependencies": {
    "@types/react": "^18.3.0",
    "@types/react-dom": "^18.3.0",
    "@vitejs/plugin-react": "^4.3.0",
    "vite": "^5.4.0"
  },
  "scripts": {
    "build:web": "vite build --config web/vite.config.ts",
    "dev:web": "vite --config web/vite.config.ts",
    "build": "tsc && node ... && npm run build:web"
  }
}
```

- [ ] **Step 2: vite.config.ts**

```typescript
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  root: path.resolve(__dirname),
  build: {
    outDir: path.resolve(__dirname, '../dist/web'),
    emptyOutDir: true,
  },
  server: {
    proxy: { '/api': 'http://127.0.0.1:9473' },
  },
});
```

- [ ] **Step 3: App.tsx with routes**

```tsx
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Layout } from './components/Layout';
import { OverviewPage } from './pages/OverviewPage';
import { GraphPage } from './pages/GraphPage';
import { ReposPage } from './pages/ReposPage';
import { SettingsPage } from './pages/SettingsPage';

const queryClient = new QueryClient();

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route path="/" element={<OverviewPage />} />
            <Route path="/graph" element={<GraphPage />} />
            <Route path="/repos" element={<ReposPage />} />
            <Route path="/settings" element={<SettingsPage />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
```

- [ ] **Step 4: Build web**

Run: `cd graph-federation && npm install && npm run build:web`
Expected: `dist/web/index.html` exists

- [ ] **Step 5: Commit**

---

## Task 8: API client + Layout shell

**Files:**
- Create: `graph-federation/web/src/api/client.ts`
- Create: `graph-federation/web/src/components/Layout.tsx`
- Create: `graph-federation/web/src/components/Header.tsx`
- Create: `graph-federation/web/src/styles/layout.css`

- [ ] **Step 1: API client**

```typescript
// web/src/api/client.ts
async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json', ...init?.headers },
    ...init,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ message: res.statusText }));
    throw new Error((err as { message?: string }).message ?? res.statusText);
  }
  return res.json() as Promise<T>;
}

export const federationApi = {
  meta: () => api<{ org: string; manifestPath: string; ready: boolean; initializedAt?: string }>('/api/meta'),
  status: () => api<{ repos: Array<{ repoId: string; status: string }>; stats: Record<string, number> }>('/api/status'),
  topology: () => api<{ nodes: unknown[]; edges: unknown[]; stats: Record<string, number> }>('/api/graph/topology'),
  manifest: () => api<{ org: string; root: string; repos: unknown[]; env_map: Record<string, string>; strict_profile: boolean }>('/api/manifest'),
  saveManifest: (body: unknown) => api('/api/manifest', { method: 'PUT', body: JSON.stringify(body) }),
  sync: (body?: { repoId?: string }) => api('/api/sync', { method: 'POST', body: JSON.stringify(body ?? {}) }),
  init: (body?: { repoId?: string }) => api('/api/init', { method: 'POST', body: JSON.stringify(body ?? {}) }),
  repoSubgraph: (repoId: string) => api(`/api/graph/repo/${encodeURIComponent(repoId)}`),
  queryImpact: (body: { symbol_id: string; max_depth?: number; min_score?: number }) =>
    api('/api/query/impact', { method: 'POST', body: JSON.stringify(body) }),
  queryPath: (body: { from_service: string; to_service: string }) =>
    api('/api/query/path', { method: 'POST', body: JSON.stringify(body) }),
};
```

- [ ] **Step 2: Layout with sidebar nav + Header**

Header buttons:
- `Refresh` → `queryClient.invalidateQueries()`
- `Sync All` → `federationApi.sync()` then alert「Sync 完成，请点击刷新更新图谱」

- [ ] **Step 3: Manual verify**

Run serve + open browser at `/` — shell renders with 4 nav links

- [ ] **Step 4: Commit**

---

## Task 9: Overview page

**Files:**
- Create: `graph-federation/web/src/pages/OverviewPage.tsx`
- Create: `graph-federation/web/src/components/MiniGraph.tsx` (optional: reuse GraphCanvas simplified)

- [ ] **Step 1: Implement OverviewPage**

Sections:
1. Status cards from `/api/status` + `/api/meta`
2. Repo table with status badge (ok=green, warn=yellow, error=red, never=gray)
3. Per-row: Sync button → `federationApi.sync({ repoId })`
4. If `!ready`: yellow banner + Init button → `federationApi.init()`
5. Mini topology: fetch `/api/graph/topology`, render small Cytoscape or link to `/graph`

- [ ] **Step 2: Manual verify against polyrepo-mini**

- [ ] **Step 3: Commit**

---

## Task 10: Graph page + Cytoscape

**Files:**
- Create: `graph-federation/web/src/components/GraphCanvas.tsx`
- Create: `graph-federation/web/src/pages/GraphPage.tsx`

- [ ] **Step 1: GraphCanvas component**

```tsx
import cytoscape, { Core } from 'cytoscape';
import { useEffect, useRef } from 'react';

interface GraphCanvasProps {
  nodes: Array<{ id: string; label: string; type: string }>;
  edges: Array<{ id: string; src: string; dst: string; confidence: string }>;
  highlightIds?: Set<string>;
  onSelect?: (id: string) => void;
}

export function GraphCanvas({ nodes, edges, highlightIds, onSelect }: GraphCanvasProps) {
  const ref = useRef<HTMLDivElement>(null);
  const cyRef = useRef<Core | null>(null);

  useEffect(() => {
    if (!ref.current) return;
    cyRef.current?.destroy();
    cyRef.current = cytoscape({
      container: ref.current,
      elements: [
        ...nodes.map((n) => ({ data: { id: n.id, label: n.label, type: n.type } })),
        ...edges.map((e) => ({ data: { id: e.id, source: e.src, target: e.dst, confidence: e.confidence } })),
      ],
      style: [
        { selector: 'node', style: { label: 'data(label)', 'text-valign': 'center', 'font-size': 10 } },
        { selector: 'node[type = "service"]', style: { shape: 'round-rectangle', 'background-color': '#4a90d9' } },
        { selector: 'edge[confidence = "inferred"]', style: { 'line-style': 'dashed' } },
        { selector: 'edge[confidence = "ambiguous"]', style: { 'line-style': 'dotted' } },
        { selector: '.highlight', style: { 'border-width': 3, 'border-color': '#f5a623' } },
      ],
      layout: { name: 'cose', animate: false },
    });
    cyRef.current.on('tap', 'node', (evt) => onSelect?.(evt.target.id()));
    return () => cyRef.current?.destroy();
  }, [nodes, edges, onSelect]);

  useEffect(() => {
    const cy = cyRef.current;
    if (!cy || !highlightIds) return;
    cy.nodes().removeClass('highlight');
    cy.nodes().forEach((n) => {
      if (highlightIds.has(n.id())) n.addClass('highlight');
    });
  }, [highlightIds]);

  return <div ref={ref} style={{ width: '100%', height: '100%', minHeight: 480 }} />;
}
```

- [ ] **Step 2: GraphPage features**

- Fetch topology via React Query
- Toolbar: text search filters visible nodes
- Query panel tabs: Impact / Path (two service inputs) — call API, collect node ids from result, pass as `highlightIds`
- Side panel: selected node details; if type=service, show「下钻」button → fetch `repoSubgraph` and replace canvas elements
- Edge click → `GET /api/edges/:id` show evidence

- [ ] **Step 3: Manual verify**

- [ ] **Step 4: Commit**

---

## Task 11: Repos + Settings pages

**Files:**
- Create: `graph-federation/web/src/components/RepoForm.tsx`
- Create: `graph-federation/web/src/pages/ReposPage.tsx`
- Create: `graph-federation/web/src/pages/SettingsPage.tsx`

- [ ] **Step 1: ReposPage**

- Load manifest
- Table + Add / Edit / Delete
- `RepoForm` fields: id (disabled on edit), path, kind select, languages comma-separated, codegraph checkbox, profile_override
- Save → `federationApi.saveManifest(fullManifest)`
- Post-save banner with Init + Sync shortcuts

- [ ] **Step 2: SettingsPage**

- Edit org, strict_profile, env_map (dynamic key-value rows)
- root + version read-only
- Save → PUT /api/manifest

- [ ] **Step 3: Manual verify**

- Add repo in UI → check manifest.yaml on disk
- Edit env_map → reload page → values persist

- [ ] **Step 4: Commit**

---

## Task 12: Docs + final build

**Files:**
- Modify: `graph-federation/README.md`
- Modify: `docs/superpowers/specs/2026-05-27-graph-federation-web-ui-design.md` (status → 已批准)

- [ ] **Step 1: Update README**

Add section:

```markdown
### Web UI

```bash
graph-federation serve --manifest path/to/manifest.yaml
# open http://127.0.0.1:9473
```

Dev mode (API + Vite separately):
```bash
# terminal 1
graph-federation serve --manifest fixtures/polyrepo-mini/manifest.yaml
# terminal 2
npm run dev:web
```
```

- [ ] **Step 2: Full build + test**

Run:
```bash
cd graph-federation
npm test
npm run build
graph-federation serve --manifest fixtures/polyrepo-mini/manifest.yaml
```

Verify acceptance criteria from spec §10 (8 items).

- [ ] **Step 3: Commit**

```bash
git add graph-federation/README.md docs/superpowers/specs/2026-05-27-graph-federation-web-ui-design.md
git commit -m "docs: add Web UI usage and mark Phase B spec approved"
```

---

## Spec Coverage Checklist

| Spec § | Task |
|--------|------|
| serve CLI | Task 6 |
| 127.0.0.1 only | Task 5 (bind address in startServer) |
| REST API §5 | Task 5 |
| saveManifest §6.1 | Task 1 |
| topology §6.2 | Task 2 |
| repo-subgraph §6.3 | Task 3 |
| repo status §6.5 | Task 4 |
| Overview §4.2 | Task 9 |
| Graph §4.3 | Task 10 |
| Repos §4.4 | Task 11 |
| Settings §4.5 | Task 11 |
| Manual refresh §5.3 | Task 8 Header |
| Tests §9 | Tasks 1–5, 12 |
| Acceptance §10 | Task 12 |

---

## Execution Notes

- **Listen address:** `server.listen(port, '127.0.0.1')` — never `0.0.0.0`
- **Reuse QueryDb:** topology/subgraph use `openQueryDb` from `query/shared.ts` (readonly) — do not extend `FederationDb` write store unless needed
- **Profile endpoints:** wire to existing `runProfileShow/Refresh/Confirm` from `cli/commands/profile.ts`
- **Blast/Shared/Context queries:** add to GraphPage query panel in Task 10 same pattern as Impact/Path
