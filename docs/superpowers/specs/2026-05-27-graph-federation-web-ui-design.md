# Graph Federation Web UI 设计规格

**日期：** 2026-05-27  
**状态：** 已批准 — 实施计划见 `docs/superpowers/plans/2026-05-27-graph-federation-web-ui.md`  
**范围：** Phase B — 本地开发者 Web UI（图谱查看 + manifest/仓库管理）  
**依赖：** Phase A CLI + MCP（`graph-federation` v0.1.x）

---

## 1. 背景与目标

### 1.1 问题

Phase A 仅提供 CLI 与 MCP，开发者可以查询跨服务 impact、路径、共享资源，但缺少：

- 直观的服务级拓扑可视化
- 在浏览器中管理 `manifest.yaml` 与各仓 sync/profile 状态
- 与 MCP 查询等价的交互式探索（高亮子图、查看 evidence）

### 1.2 目标

新增 `graph-federation serve` 命令，在本地启动 Web UI，与 CLI/MCP 共用同一 manifest 与 `federation.db`。

### 1.3 已确认需求

| 维度 | 选择 |
|------|------|
| 部署 | 本地开发者自用，`127.0.0.1` only，无认证 |
| 功能重心 | 图谱查看 + 仓库/manifest 管理并重 |
| 图谱粒度 | 默认服务级拓扑；点击 service 懒加载 symbol 子图 |
| Manifest | UI 完整增删改 repo 条目，写回 `manifest.yaml` |
| 工作区 | 启动时 `--manifest` 绑定单一 org |
| 数据刷新 | 手动刷新（读 `federation.db` 快照） |

### 1.4 非目标（MVP 不做）

- 多 manifest 切换
- 自动轮询 / WebSocket 推送
- 团队共享部署、权限、审计
- Neo4j 导出
- symbol 级全量图谱首屏渲染
- CI PR 影响分析（Phase C）

---

## 2. 方案选型

### 2.1 候选方案

| 方案 | 描述 | 结论 |
|------|------|------|
| **A. 内嵌 SPA + HTTP API** | `web/`（Vite + React）+ `src/server/` REST，复用现有 TS 模块 | ✅ 采用 |
| B. 单页静态 HTML | 类似 Graphify 单 HTML + Cytoscape | manifest CRUD 维护成本高 |
| C. 独立 UI 包 | 单独 npm 包 | 本地工具安装负担过重 |

### 2.2 技术栈

| 层 | 选型 |
|----|------|
| 后端 | Node 内置 HTTP 或 Fastify，挂载于 `serve` 命令 |
| 前端 | React 18 + TypeScript + Vite |
| 路由 | React Router（4 个扁平页面） |
| 图谱 | Cytoscape.js |
| 服务端状态 | React Query（手动 `invalidateQueries` 刷新） |
| 样式 | CSS Modules 或 Tailwind（轻量工具风） |

---

## 3. 架构

```
graph-federation serve --manifest ~/work/acme/manifest.yaml [--port 9473]
        │
        ▼
┌─────────────────────────────────────────────┐
│  Local HTTP Server (127.0.0.1 only)         │
│  ├── /api/*     REST → 现有 TS 模块         │
│  └── /*         Vite 构建的 SPA 静态资源     │
└─────────────────────────────────────────────┘
        │ reads/writes
        ▼
manifest.yaml  +  .graph-federation/
                  ├── federation.db
                  ├── meta.json
                  └── sync.log
```

### 3.1 目录结构（新增）

```
graph-federation/
├── src/
│   ├── server/
│   │   ├── index.ts        # serve 命令入口
│   │   ├── routes.ts       # REST 路由
│   │   └── context.ts      # 绑定 manifestPath
│   ├── manifest/
│   │   └── save.ts         # 新增：原子写 manifest.yaml
│   ├── query/
│   │   ├── topology.ts     # 新增：服务级拓扑
│   │   └── repo-subgraph.ts # 新增：单仓 symbol 子图
│   └── ...
└── web/
    ├── src/
    │   ├── pages/          # Overview, Graph, Repos, Settings
    │   ├── components/
    │   └── api/            # fetch 封装
    └── vite.config.ts
```

### 3.2 设计原则

- **写路径单一**：manifest 写入、sync、profile 操作均经 API 调用现有 CLI 逻辑，不重复实现。
- **读路径分层**：服务级拓扑由专用 API 聚合返回，禁止前端一次性加载全库 nodes。
- **本地优先**：仅监听 loopback；API 不接受任意文件路径参数。
- **与 MCP 等价**：query 类 API 参数与 `federation_*` MCP 工具对齐。

---

## 4. 页面设计

### 4.1 布局

```
┌──────────────────────────────────────────────────────────┐
│ Header: [org]  manifest路径(只读)  [刷新] [Sync 全部]     │
├──────────┬───────────────────────────────────────────────┤
│ Sidebar  │  Main Content                                 │
│ 概览     │                                               │
│ 图谱     │                                               │
│ 仓库     │                                               │
│ 设置     │                                               │
└──────────┴───────────────────────────────────────────────┘
```

**Header 全局操作：**

- **刷新**：`invalidateQueries` 重新拉取 status + topology
- **Sync 全部**：`POST /api/sync`，完成后 toast 提示「请点刷新更新图谱」
- 显示上次 sync 时间（`meta.json` + `sync.log` 末行）

### 4.2 概览（`/`）

| 区域 | 内容 |
|------|------|
| 状态卡片 | initialized、service 数、边数、ambiguous 边数、最后 sync 时间 |
| 仓库表格 | id / kind / languages / sync 状态 / profile 状态 / 操作 |
| 单仓操作 | Sync、Profile、跳转图谱聚焦 |
| 迷你拓扑 | 只读服务级缩略图，点击跳转图谱页 |

**仓库 sync 状态：**

| 状态 | 含义 |
|------|------|
| 绿 | 该仓在最后一次 sync 中成功 |
| 黄 | sync 完成但有警告（EXTRACT_WARN / LINK_PARTIAL） |
| 红 | REPO_SKIP / 路径不存在 / 从未 sync |

未 init 时显示黄色 banner +「Initialize Federation」按钮。

### 4.3 图谱（`/graph`）

| 区域 | 内容 |
|------|------|
| 画布 | Cytoscape 服务级拓扑 |
| 工具栏 | 搜索、层过滤（L0/L2/L3）、confidence 过滤、布局切换 |
| 查询面板 | Impact / Path / Blast / Shared / Context，结果高亮子图 |
| 详情面板 | 节点/边 props、confidence、evidence |
| 下钻 | 点击 service → 懒加载 `/api/graph/repo/:id` symbol 子图 |

**节点视觉：**

- `service`：圆角矩形，按 kind 分色（backend / frontend / infra）
- `db` / `cache` / `topic`：L0 资源形状区分
- 边：实线 = extracted，虚线 = inferred，点线 = ambiguous；hover 显示 score

**拓扑节点 type 白名单（服务端过滤）：**

`service`, `db`, `cache`, `mq_topic`, `gateway`, 及其他 L0/L2 资源类型；排除 symbol、function 等 L1 细粒度节点。

### 4.4 仓库（`/repos`）

| 功能 | 说明 |
|------|------|
| 列表 | 所有 `repos[]`，可排序 |
| 新增 | id、path、kind、languages[]、codegraph、profile_override |
| 编辑 | 同上；**id 创建后不可改** |
| 删除 | 确认对话框；不删除磁盘目录或 `.codegraph/` |
| 保存 | Zod 校验 → 原子写 `manifest.yaml` |
| 单仓操作 | Sync、Profile show/refresh/confirm |

保存后提示：「若新增/修改 repo，建议 Init + Sync」，并提供快捷按钮。

### 4.5 设置（`/settings`）

| 字段 | 可编辑 |
|------|--------|
| `org` | ✅ |
| `root` | 只读（改 root 需手动编辑 yaml） |
| `strict_profile` | ✅ |
| `env_map` | ✅ key-value 编辑器 |
| `version` | 只读 |

---

## 5. REST API

启动时 manifest 路径注入 server context；所有路由隐式使用该 manifest。

| Method | Path | 说明 |
|--------|------|------|
| GET | `/api/meta` | org、manifest 路径、root、initializedAt |
| GET | `/api/manifest` | 完整 manifest |
| PUT | `/api/manifest` | 保存 manifest（Zod + 原子写） |
| POST | `/api/init` | `{ repoId? }` |
| POST | `/api/sync` | `{ repoId?, layer?, dryRun? }` |
| GET | `/api/status` | 联邦统计 + 各仓状态 |
| GET | `/api/graph/topology` | 服务级节点/边 |
| GET | `/api/graph/repo/:id` | 单仓 symbol 子图 |
| GET | `/api/edges/:id` | 边详情 + evidence |
| POST | `/api/query/impact` | `{ symbol_id, max_depth?, min_score? }` |
| POST | `/api/query/blast` | `{ node_id, max_depth?, min_score? }` |
| POST | `/api/query/path` | `{ from_service, to_service }` |
| GET | `/api/query/shared` | `?resource=` |
| GET | `/api/query/context` | `?q=` |
| GET | `/api/profile/:repoId` | profile JSON |
| POST | `/api/profile/:repoId/refresh` | 强制刷新 profile |
| POST | `/api/profile/:repoId/confirm` | 确认 profile |
| GET | `/api/sync-log` | 最近 N 条 sync 记录 |

### 5.1 拓扑响应形状

```typescript
interface TopologyResponse {
  nodes: Array<{
    id: string;
    type: string;
    repoId?: string;
    layer: string;
    label: string;
    props: Record<string, unknown>;
  }>;
  edges: Array<{
    id: string;
    type: string;
    src: string;
    dst: string;
    confidence: 'extracted' | 'inferred' | 'ambiguous';
    score: number;
  }>;
  stats: {
    nodeCount: number;
    edgeCount: number;
    ambiguousEdges: number;
  };
}
```

### 5.2 manifest 写入

1. 请求体经 `ManifestSchema` 校验
2. 写 `{manifest}.tmp` → `fs.rename` 原子替换
3. 失败时不覆盖原文件，返回 400 + 字段错误

### 5.3 sync 行为

MVP 采用**同步 HTTP 响应**（前端 loading 态）。30 仓规模内可接受；若超时 >60s，后续迭代改为 job + SSE。

sync 完成后**不**自动刷新图谱；用户手动点「刷新」。

---

## 6. 新增后端模块

### 6.1 `saveManifest(manifestPath, data)`

- 输入：符合 schema 的 manifest 对象（不含运行时 `rootPath` / `absolutePath`）
- 输出：写入后的 manifest 路径
- 保留 yaml 字段顺序可读性（使用 `yaml` stringify）

### 6.2 `query/topology.ts`

- 从 `federation.db` 查询 nodes/edges
- 按 type 白名单过滤服务级节点
- 边：两端均在白名单内，或为 service ↔ 资源 跨层边
- 返回 stats（含 ambiguous 边计数）

### 6.3 `query/repo-subgraph.ts`

- 参数：`repoId`
- 返回：该 repo 的 symbol、http_route、http_client、mq_* 等 L1/L2 节点及内部边
- 若无 L1 数据，返回空图 + `{ reason: 'no_l1_data' }`

### 6.4 扩展 `db/store.ts`

为 topology / repo-subgraph 增加只读查询方法（`listNodesByTypes`, `listEdgesForNodes` 等），避免在 server 层直接写 SQL。

### 6.5 各仓 sync 状态

MVP：解析 `sync.log` 末条记录 + 检查 repo `absolutePath` 是否存在。  
后续可扩展为结构化 `sync.jsonl`（与原 Phase A spec 对齐）。

---

## 7. 错误处理

| 场景 | 行为 |
|------|------|
| federation 未 init | 概览 banner + Init 按钮；图谱空状态 |
| manifest 校验失败 | 400 + 字段级错误 |
| sync REPO_SKIP | 该仓标红，显示缺失路径 |
| sync 进行中 | 按钮 disabled |
| federation.db 不存在 | 图谱引导 sync |
| 下钻无 L1 | 提示「请先 sync --layer code」 |
| 端口占用 | CLI exit 2，提示 `--port` |
| 外部修改 manifest | 刷新时重新 GET；MVP 不做 etag 冲突检测 |

---

## 8. 构建与开发

### 8.1 CLI

```bash
graph-federation serve --manifest path/to/manifest.yaml [--port 9473] [--dev]
```

| 模式 | 行为 |
|------|------|
| 生产（默认） | 服务 `dist/web/` 静态资源 + API |
| `--dev` | Vite dev server 代理 `/api` 到后端 |

### 8.2 构建流水线

```json
{
  "scripts": {
    "build": "tsc && npm run build:web && ...",
    "build:web": "vite build --config web/vite.config.ts",
    "dev:web": "vite --config web/vite.config.ts"
  }
}
```

Vite `outDir` → `dist/web/`。

---

## 9. 测试策略

| 层级 | 内容 |
|------|------|
| 单元 | `saveManifest` 往返、topology 过滤、repo-subgraph 边界 |
| 集成 | 对 `fixtures/polyrepo-mini` 起 serve，`/api/graph/topology` 快照断言 |
| E2E（可选） | Playwright：改 manifest → sync → refresh → 节点数变化 |

---

## 10. 验收标准

1. `graph-federation serve --manifest fixtures/polyrepo-mini/manifest.yaml` 可打开 UI
2. 概览页显示 4 个 repo 及 sync 状态
3. 图谱页渲染服务级拓扑，点击 service 可下钻
4. 仓库页可增删改 repo 并写回 manifest.yaml
5. 设置页可编辑 org、env_map、strict_profile
6. Impact/Path/Blast/Shared/Context 查询可在图谱高亮结果
7. 手动刷新后图谱与 status 更新
8. 仅监听 127.0.0.1，无认证

---

## 11. 与 Phase A 关系

| 组件 | 变更 |
|------|------|
| CLI | 新增 `serve` 子命令 |
| MCP | 无变更 |
| federation.db schema | 无变更（仅新增读查询） |
| manifest.yaml schema | 无变更（新增 save 能力） |

原统一知识图谱 spec（Phase B 路线图）中「Web UI」条目由本规格具体化。

---

*本规格经 brainstorming 评审通过；实施计划见 plans/2026-05-27-graph-federation-web-ui.md。*
