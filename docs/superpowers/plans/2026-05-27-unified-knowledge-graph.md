# Graph Federation（统一知识图谱）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a local-first `graph-federation` CLI + MCP that merges per-repo subgraphs (CodeGraph, extractors, docs) into `federation.db` for cross-service impact analysis in Cursor.

**Architecture:** TypeScript monorepo — CLI/Aggregator/MCP/Linker in Node; language extractors as pluggable modules. Per-repo artifacts stay in each repo; Aggregator writes only to `.graph-federation/federation.db`. Stack Profiler calls LLM on init/hash change.

**Tech Stack:** TypeScript, `better-sqlite3`, `commander`, `@modelcontextprotocol/sdk`, `zod`, `yaml`, `vitest`; integrates `@colbymchenry/codegraph` SQLite read-only; optional Graphify subprocess for `--l3 deep`.

**Spec:** `docs/superpowers/specs/2026-05-27-unified-knowledge-graph-design.md`

---

## File Structure (target repo layout)

```
graph-federation/
├── package.json
├── tsconfig.json
├── vitest.config.ts
├── src/
│   ├── index.ts                 # CLI entry
│   ├── cli/
│   │   ├── commands/init.ts
│   │   ├── commands/sync.ts
│   │   └── commands/profile.ts
│   ├── manifest/
│   │   ├── schema.ts            # zod Manifest
│   │   └── load.ts
│   ├── db/
│   │   ├── schema.sql
│   │   ├── migrate.ts
│   │   └── store.ts             # nodes/edges upsert
│   ├── types/
│   │   ├── node.ts
│   │   └── edge.ts
│   ├── codegraph/
│   │   └── project.ts           # read .codegraph/*.db
│   ├── profiler/
│   │   ├── signals.ts           # hash inputs
│   │   ├── stack-profiler.ts    # LLM + schema validate
│   │   └── profile-schema.ts
│   ├── extractors/
│   │   ├── registry.ts
│   │   ├── types.ts             # ExtractorPlugin interface
│   │   ├── config/index.ts      # L0 yaml/env
│   │   ├── python/index.ts
│   │   ├── typescript/index.ts
│   │   └── java/index.ts
│   ├── l3/
│   │   ├── markdown-parser.ts
│   │   └── graphify-runner.ts
│   ├── linker/
│   │   ├── normalize-path.ts
│   │   ├── http-linker.ts
│   │   ├── mq-linker.ts
│   │   ├── grpc-linker.ts
│   │   └── l0-shared.ts
│   ├── aggregator/
│   │   ├── pipeline.ts
│   │   └── staging.ts
│   ├── query/
│   │   ├── impact.ts
│   │   ├── blast.ts
│   │   ├── path.ts
│   │   ├── shared.ts
│   │   └── context.ts
│   └── mcp/
│       ├── server.ts
│       └── tools.ts
├── fixtures/polyrepo-mini/
│   ├── manifest.yaml
│   ├── order-service/ ...
│   ├── payment-service/ ...
│   ├── notification-service/ ...
│   └── web-frontend/ ...
└── tests/
    ├── normalize-path.test.ts
    ├── http-linker.test.ts
    ├── manifest.test.ts
    └── integration/sync-mini.test.ts
```

---

## Task 1: Project scaffold

**Files:**
- Create: `graph-federation/package.json`
- Create: `graph-federation/tsconfig.json`
- Create: `graph-federation/vitest.config.ts`
- Create: `graph-federation/src/index.ts`

- [ ] **Step 1: Init package**

```json
{
  "name": "@acme/graph-federation",
  "version": "0.1.0",
  "type": "module",
  "bin": { "graph-federation": "./dist/index.js" },
  "scripts": {
    "build": "tsc",
    "test": "vitest run",
    "dev": "tsx src/index.ts"
  },
  "dependencies": {
    "@modelcontextprotocol/sdk": "^1.12.0",
    "better-sqlite3": "^11.0.0",
    "commander": "^13.0.0",
    "yaml": "^2.4.0",
    "zod": "^3.23.0"
  },
  "devDependencies": {
    "@types/better-sqlite3": "^7.6.0",
    "tsx": "^4.0.0",
    "typescript": "^5.5.0",
    "vitest": "^2.0.0"
  }
}
```

- [ ] **Step 2: Minimal CLI**

```typescript
// src/index.ts
#!/usr/bin/env node
import { Command } from 'commander';
const program = new Command();
program.name('graph-federation').version('0.1.0');
program.command('status').description('Show federation status').action(() => {
  console.log(JSON.stringify({ ready: false, reason: 'not initialized' }));
});
program.parse();
```

- [ ] **Step 3: Run build**

Run: `cd graph-federation && npm install && npm run build`  
Expected: `dist/index.js` exists

- [ ] **Step 4: Commit**

```bash
git add graph-federation/
git commit -m "chore: scaffold graph-federation package"
```

---

## Task 2: Core types + federation DB schema

**Files:**
- Create: `graph-federation/src/types/node.ts`
- Create: `graph-federation/src/types/edge.ts`
- Create: `graph-federation/src/db/schema.sql`
- Create: `graph-federation/src/db/migrate.ts`
- Create: `graph-federation/src/db/store.ts`
- Test: `graph-federation/tests/store.test.ts`

- [ ] **Step 1: Write failing test for upsert**

```typescript
// tests/store.test.ts
import { describe, it, expect, beforeEach } from 'vitest';
import { openFederationDb } from '../src/db/store.js';
import fs from 'fs';
import path from 'path';
import os from 'os';

describe('store', () => {
  it('upserts node and edge', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-'));
    const db = openFederationDb(path.join(tmp, 'federation.db'));
    db.upsertNode({ id: 'order-service::svc:order-service', type: 'service', repoId: 'order-service', layer: 'meta', props: {} });
    db.upsertEdge({
      id: 'e1', type: 'http_calls', src: 'order-service::client:refund', dst: 'payment-service::route:POST:/api/v1/refund',
      confidence: 'inferred', source: 'static-py', evidence: ['client.py:10'], score: 0.8,
    });
    const edge = db.getEdge('e1');
    expect(edge?.confidence).toBe('inferred');
    db.close();
  });
});
```

- [ ] **Step 2: Run test — expect FAIL**

Run: `npm test -- tests/store.test.ts`  
Expected: FAIL `openFederationDb not found`

- [ ] **Step 3: Implement schema + store**

```sql
-- src/db/schema.sql
CREATE TABLE IF NOT EXISTS nodes (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  repo_id TEXT,
  layer TEXT NOT NULL,
  props JSON NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS edges (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  src TEXT NOT NULL,
  dst TEXT NOT NULL,
  confidence TEXT NOT NULL,
  source TEXT NOT NULL,
  evidence JSON NOT NULL DEFAULT '[]',
  score REAL NOT NULL DEFAULT 0.5,
  repo_id TEXT,
  FOREIGN KEY (src) REFERENCES nodes(id),
  FOREIGN KEY (dst) REFERENCES nodes(id)
);
CREATE INDEX IF NOT EXISTS idx_edges_src ON edges(src);
CREATE INDEX IF NOT EXISTS idx_edges_dst ON edges(dst);
CREATE INDEX IF NOT EXISTS idx_edges_type ON edges(type);
```

Implement `openFederationDb`, `upsertNode`, `upsertEdge`, `getEdge` in `store.ts` using `better-sqlite3` + `migrate.ts` running `schema.sql`.

- [ ] **Step 4: Run test — expect PASS**

- [ ] **Step 5: Commit**

```bash
git commit -m "feat: federation sqlite schema and store"
```

---

## Task 3: Manifest loader (P0)

**Files:**
- Create: `graph-federation/src/manifest/schema.ts`
- Create: `graph-federation/src/manifest/load.ts`
- Test: `graph-federation/tests/manifest.test.ts`

- [ ] **Step 1: Failing test**

```typescript
import { loadManifest } from '../src/manifest/load.js';
import { describe, it, expect } from 'vitest';

it('loads repos with resolved absolute paths', () => {
  const m = loadManifest('fixtures/polyrepo-mini/manifest.yaml');
  expect(m.repos).toHaveLength(4);
  expect(m.repos[0].absolutePath).toContain('order-service');
});
```

- [ ] **Step 2: Implement zod schema**

```typescript
// schema.ts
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
```

`load.ts`: parse YAML, expand `~`, resolve `absolutePath = join(root, path)`.

- [ ] **Step 3: Pass test + commit**

---

## Task 4: Init command + federation workspace (P0)

**Files:**
- Create: `graph-federation/src/cli/commands/init.ts`
- Modify: `graph-federation/src/index.ts`

- [ ] **Step 1: init creates `.graph-federation/`**

```typescript
// init.ts — behavior
// graph-federation init --manifest <path>
// 1. loadManifest
// 2. mkdir <root>/.graph-federation/{staging,l3-cache}
// 3. openFederationDb(<root>/.graph-federation/federation.db)
// 4. upsert service node per repo
// 5. write meta.json { manifestPath, initializedAt }
```

- [ ] **Step 2: Integration test**

```typescript
// tests/integration/init-mini.test.ts
// spawn CLI on fixtures/polyrepo-mini, assert federation.db exists + 4 service nodes
```

- [ ] **Step 3: Commit**

---

## Task 5: Path normalization + HTTP linker (P2 prep, test-first)

**Files:**
- Create: `graph-federation/src/linker/normalize-path.ts`
- Create: `graph-federation/src/linker/http-linker.ts`
- Test: `graph-federation/tests/normalize-path.test.ts`
- Test: `graph-federation/tests/http-linker.test.ts`

- [ ] **Step 1: normalize-path tests**

```typescript
import { normalizePath } from '../src/linker/normalize-path.js';
expect(normalizePath('/api/v1/orders/{id}/')).toBe('/api/v1/orders/:id');
expect(normalizePath('/api/v1/orders/{order_id}/cancel')).toBe('/api/v1/orders/:id/cancel');
```

Implement: strip trailing slash; replace `{...}` with `:id` (first pass single `:id` placeholder per spec).

- [ ] **Step 2: http-linker test**

```typescript
import { linkHttp } from '../src/linker/http-linker.js';
const routes = [{ repoId: 'payment-service', method: 'POST', path: '/api/v1/refund', nodeId: 'payment-service::route:...' }];
const clients = [{ repoId: 'order-service', method: 'POST', path: '/api/v1/refund', nodeId: 'order-service::client:...' }];
const edges = linkHttp(clients, routes, {});
expect(edges).toHaveLength(1);
expect(edges[0].confidence).toBe('extracted');
```

- [ ] **Step 3: Implement + commit**

---

## Task 6: Python extractor — FastAPI routes + httpx clients (P2)

**Files:**
- Create: `graph-federation/src/extractors/types.ts`
- Create: `graph-federation/src/extractors/registry.ts`
- Create: `graph-federation/src/extractors/python/index.ts`
- Test: `graph-federation/tests/extractors/python-fastapi.test.ts`
- Fixture: `graph-federation/fixtures/snippets/fastapi_route.py`

- [ ] **Step 1: ExtractorPlugin interface**

```typescript
export interface ExtractResult { nodes: Node[]; edges: Edge[]; errors: { file: string; message: string }[] }
export interface ExtractorPlugin {
  id: string;
  languages: string[];
  extract(repoId: string, rootPath: string, profile: RepoProfile): Promise<ExtractResult>;
}
```

- [ ] **Step 2: Failing test with snippet**

Fixture `fastapi_route.py`:
```python
@router.post("/api/v1/orders/{order_id}/cancel")
async def cancel_order(): ...
```

Expect `http_route` node method POST, normalized path `/api/v1/orders/:id/cancel`.

- [ ] **Step 3: Implement regex+line scanner** (tree-sitter optional follow-up)

Use conservative regex for `@router.(get|post|put|delete|patch)\("..."` and `httpx.(get|post)...`.

- [ ] **Step 4: Write `extracted.json` to staging**

`staging/<repo-id>/extracted.json` — aggregator input format.

- [ ] **Step 5: Commit**

---

## Task 7: TypeScript extractor — axios + NestJS (P2)

**Files:**
- Create: `graph-federation/src/extractors/typescript/index.ts`
- Test: `graph-federation/tests/extractors/typescript-axios.test.ts`

- [ ] **Step 1–4:** Same TDD pattern for `axios.post(\`/api/v1/orders/${id}/cancel\`)` and `@Controller` + `@Post`.

---

## Task 8: Java extractor — Spring + Feign (P2)

**Files:**
- Create: `graph-federation/src/extractors/java/index.ts`
- Test: `graph-federation/tests/extractors/java-feign.test.ts`

- [ ] **Feign `@FeignClient(name = "payment-service")` → inferred/extracted edge with service mapping from manifest `env_map` + name.**

---

## Task 9: Config extractor L0 (P4)

**Files:**
- Create: `graph-federation/src/extractors/config/index.ts`
- Test: `graph-federation/tests/extractors/config-env.test.ts`

- [ ] **Parse `DATABASE_URL`, `REDIS_URL`, `spring.datasource.url` from `.env` and `application.yml`.**
- [ ] **Emit `db`, `cache` nodes + `reads`/`writes` when ORM table known from python/java extractor.**

---

## Task 10: MQ + gRPC linkers (P3)

**Files:**
- Create: `graph-federation/src/linker/mq-linker.ts`
- Create: `graph-federation/src/linker/grpc-linker.ts`
- Extend python/java/ts extractors for topic + stub patterns

- [ ] **Topic exact match links `publishes` → `subscribes` across repos.**
- [ ] **gRPC `(Service, Method)` match.**

---

## Task 11: CodeGraph L1 projection (P1)

**Files:**
- Create: `graph-federation/src/codegraph/project.ts`
- Create: `graph-federation/src/aggregator/l1-projector.ts`

- [ ] **Read `<repo>/.codegraph/graph.db` (or documented path from @colbymchenry/codegraph).**
- [ ] **Map symbols/files/calls to global ids `repoId::symbol:...`.**
- [ ] **Test: mock sqlite fixture OR run against mini repo after `codegraph init` in fixture setup script.**

```typescript
// project.ts sketch
export function projectCodegraph(repoId: string, codegraphDbPath: string): ExtractResult
```

- [ ] **Wire `federation_impact` Step 1: delegate to codegraph_impact via spawning `npx codegraph impact` or direct DB read if schema stable.**

---

## Task 12: Stack Profiler (P0.5)

**Files:**
- Create: `graph-federation/src/profiler/signals.ts`
- Create: `graph-federation/src/profiler/profile-schema.ts`
- Create: `graph-federation/src/profiler/stack-profiler.ts`
- Create: `graph-federation/src/cli/commands/profile.ts`

- [ ] **signals.ts: compute sha256 of concatenated lockfiles + tree L2 listing.**
- [ ] **profile-schema.ts: zod RepoProfile matching spec §5.3.**
- [ ] **stack-profiler.ts: `callLLM(prompt)` pluggable — env `GRAPH_FEDERATION_LLM_ENDPOINT`; validate JSON; on fail write default profile from manifest.languages.**
- [ ] **CLI: `profile refresh --repo`, `profile confirm --repo` sets confidence extracted.**
- [ ] **Test: mock LLM returns valid JSON; invalid JSON falls back.**

---

## Task 13: Aggregator pipeline + sync CLI (P0–P5 integration)

**Files:**
- Create: `graph-federation/src/aggregator/staging.ts`
- Create: `graph-federation/src/aggregator/pipeline.ts`
- Create: `graph-federation/src/cli/commands/sync.ts`

- [ ] **pipeline.ts orchestration:**

```typescript
export async function syncRepo(manifest: Manifest, repo: RepoEntry, opts: SyncOptions) {
  if (needsProfiler(repo)) await runProfiler(repo);
  if (opts.layer !== 'l3') {
    if (repo.codegraph) await projectL1(repo);
    const profile = loadProfile(repo);
    const result = await runExtractors(repo, profile);
    writeStaging(repo.id, result);
  }
  if (opts.layer !== 'code') await runL3(repo, opts.l3Deep);
}
export async function aggregateAll(manifest: Manifest) {
  // serial: read staging → upsert → run linkers → transaction commit
}
```

- [ ] **Flags: `--repo`, `--layer code|integration|l3`, `--dry-run`, `--recover`.**
- [ ] **Log to `sync.log` / `sync.jsonl`.**

- [ ] **Integration test: `fixtures/polyrepo-mini` full sync → expect HTTP edge order→payment, shared db edge.**

---

## Task 14: Query layer + impact BFS (P1–P5)

**Files:**
- Create: `graph-federation/src/query/impact.ts`
- Create: `graph-federation/src/query/blast.ts`
- Create: `graph-federation/src/query/path.ts`
- Create: `graph-federation/src/query/shared.ts`
- Create: `graph-federation/src/query/context.ts`

- [ ] **impact.ts: L1 local impact → map symbols to L2 nodes → BFS on federation edges depth≤3, min_score≥0.5.**
- [ ] **Return tree JSON with `ambiguous` branches capped at top 3 + count.**
- [ ] **Unit test with seeded db from integration fixture.**

---

## Task 15: MCP server (P0 status → full tools)

**Files:**
- Create: `graph-federation/src/mcp/server.ts`
- Create: `graph-federation/src/mcp/tools.ts`

- [ ] **Register tools matching spec §8:**

```typescript
// tools.ts — federation_status returns per-repo: codegraph ok, profile stale, lastSync
// federation_impact(symbol_id, max_depth?, min_score?)
// federation_blast(node_id), federation_path(from, to), federation_shared(resource_id)
// federation_context(query), federation_explain(edge_id)
// federation_profile_show|refresh|confirm
```

- [ ] **stdio transport; read manifest path from env `GRAPH_FEDERATION_MANIFEST`.**

- [ ] **Document Cursor mcp.json snippet in `docs/usage.md`.**

```json
{
  "mcpServers": {
    "graph-federation": {
      "command": "npx",
      "args": ["@acme/graph-federation", "mcp"],
      "env": { "GRAPH_FEDERATION_MANIFEST": "/path/to/manifest.yaml" }
    }
  }
}
```

- [ ] **Commit**

---

## Task 16: L3 markdown parser (P5)

**Files:**
- Create: `graph-federation/src/l3/markdown-parser.ts`
- Create: `graph-federation/src/l3/graphify-runner.ts` (optional deep)

- [ ] **Parse `docs/**/*.md` for lines like `payment-service`, `POST /api/...`, `Kafka: topic`.**
- [ ] **Emit concept/doc nodes + documents/implements edges.**
- [ ] **graphify-runner: spawn `graphify <repo>/docs --no-viz --update`, convert graph.json → l3-graph.json.**

---

## Task 17: polyrepo-mini fixtures + golden tests

**Files:**
- Create: `graph-federation/fixtures/polyrepo-mini/manifest.yaml`
- Create: mini services with minimal FastAPI/Spring/React snippets
- Test: `graph-federation/tests/integration/sync-mini.test.ts`

- [ ] **3 backends: order (httpx→payment, kafka publish), payment (route), notification (kafka subscribe).**
- [ ] **1 frontend: axios call to order.**
- [ ] **Shared DATABASE_URL in order + payment.**
- [ ] **docs/order-cancel.md mentions payment + topic.**
- [ ] **Golden snapshot: `tests/__snapshots__/impact-cancel.json`.**

---

## Task 18: Developer docs（子图 vs 总图）

**Files:**
- Create: `graph-federation/docs/usage.md`
- Modify: `docs/superpowers/specs/2026-05-27-unified-knowledge-graph-design.md` — add §17 子图与总图

- [ ] **usage.md 包含：**
  - 首次 init/sync 流程
  - 日常 `sync --repo` 何时用
  - MCP 工具选择表（全局 vs 本仓 codegraph）
  - 修 bug / 新需求 walkthrough

- [ ] **Commit**

---

## Spec Coverage Self-Review

| Spec § | Task |
|--------|------|
| §3 manifest | Task 3, 4 |
| §4 data model | Task 2 |
| §5 Stack Profiler | Task 12 |
| §6 L2/L0 extractors | Tasks 6–9 |
| §7 Aggregator/Linker | Tasks 5, 10, 13, 16 |
| §8 MCP | Task 15 |
| §9 CLI | Tasks 4, 13, 12 |
| §10 CodeGraph/Graphify | Tasks 11, 16 |
| §11 errors | Task 13 (logging, recover) |
| §12 tests | Tasks 2, 5, 17 |
| §13 P0–P5 | Tasks 4→16 map to P0–P5 |
| 子图/总图用法 | Task 18 |

**Gaps intentionally deferred (Phase B/C):** Web UI, CI PR comments, Jaeger — per spec §14.

---

## Suggested implementation order (sprints)

| Sprint | Tasks | Delivers |
|--------|-------|----------|
| **S1** | 1–4, 18 | init, manifest, status, docs |
| **S2** | 2, 5, 11, 13 (code only), 14 partial, 15 status | L1 projection + basic impact |
| **S3** | 6–8, 5, 13, 15 | REST cross-service |
| **S4** | 12 | Stack Profiler |
| **S5** | 9–10, 14, 15 | MQ/gRPC/L0 + MCP complete |
| **S6** | 16–17 | L3 + golden integration |

---

## Execution prerequisites

1. Create dedicated git repo or worktree for `graph-federation` (brainstorming recommends isolated worktree).
2. Install per-repo: `npx @colbymchenry/codegraph init` in each fixture service.
3. Set `GRAPH_FEDERATION_MANIFEST` in Cursor MCP settings.

---

*Plan version: 2026-05-27 — matches spec v1.*
