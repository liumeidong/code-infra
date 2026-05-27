# Graph Federation 开发者使用指南

本文档说明如何在 polyrepo 环境中使用 Graph Federation：理解**子图 vs 总图**、完成首次初始化、日常同步节奏、MCP 工具选择，以及修 bug / 新需求的典型 walkthrough。

完整设计规格见 `docs/superpowers/specs/2026-05-27-unified-knowledge-graph-design.md` §17。

---

## 1. 子图 vs 总图

Graph Federation 采用**混合分层联邦图**架构：每个仓库独立产出子图，Aggregator 合并为跨服务的总图。

| | **子图（每仓）** | **总图（联邦）** |
|--|----------------|----------------|
| **存储位置** | 各仓 `.codegraph/`；联邦目录下 `repos/<id>/repo-profile.json`、`staging/extracted.json` | `<root>/.graph-federation/federation.db` |
| **写入方** | CodeGraph watcher（L1）、语言抽取器（L2/L0）、Stack Profiler、Markdown Parser（L3） | 仅 Aggregator（`graph-federation sync`） |
| **典型读取场景** | 本仓符号定位、调用链、单仓 impact | 跨服务 impact、服务间路径、共享 DB/Topic/Redis、文档语义关联 |
| **MCP 工具前缀** | `codegraph_*`（当前工作区仓） | `federation_*`（全局联邦库） |

### 四层模型速览

| 层 | 名称 | 来源 | 置信度 |
|----|------|------|--------|
| **L1** | 代码层 | CodeGraph 投影 | 高（extracted） |
| **L2** | 集成层 | REST/MQ/gRPC 静态抽取 + Linker | extracted / inferred / ambiguous |
| **L0** | 基础设施层 | 配置与 ORM 抽取 | 主要为 extracted |
| **L3** | 语义层 | `docs/*.md` 轻量 Parser / Graphify deep | inferred |

**核心原则：** 改代码后 CodeGraph 自动更新子图 L1；需要跨服务分析前执行 `sync --repo`；IDE Agent 查总图用 `federation_*`，仅本仓符号用 `codegraph_*`。

---

## 2. 首次 init / sync 流程

### 2.1 前置条件

1. **统一父目录**：所有仓库放在同一 org 根目录下，例如 `~/work/acme/`。
2. **manifest.yaml**：在根目录注册所有仓库（见 `fixtures/polyrepo-mini/manifest.yaml` 示例）。
3. **各仓 CodeGraph**（推荐，用于 L1）：

```bash
cd order-service
npx @colbymchenry/codegraph init
# 对其他 backend/frontend 仓重复
```

4. **构建 graph-federation CLI**：

```bash
cd graph-federation
npm install && npm run build
```

### 2.2 初始化联邦工作区

```bash
# 创建 .graph-federation/ 目录、meta.json、各仓 service 节点
graph-federation init --manifest ~/work/acme/manifest.yaml

# 可选：仅初始化单个仓
graph-federation init --manifest ~/work/acme/manifest.yaml --repo order-service
```

`init` 会创建：

```
~/work/acme/.graph-federation/
├── meta.json           # manifest 路径、初始化时间
├── federation.db       # 总图 SQLite（初始仅含 service 节点）
├── staging/            # 各仓抽取 staging
├── l3-cache/           # L3 deep 缓存
└── repos/<repo-id>/    # Stack Profiler 产出
    └── repo-profile.json
```

### 2.3 首次全量同步

```bash
graph-federation sync --manifest ~/work/acme/manifest.yaml
```

首次 `sync` 会依次对每个仓：

1. **Stack Profiler**（integration 层）：检测技术栈，生成或更新 `repo-profile.json`。
2. **L1 投影**：从各仓 `.codegraph/` 读取符号图。
3. **L2/L0 抽取**：按 profile 启用的抽取器扫描路由、MQ、gRPC、配置等。
4. **L3 抽取**：解析 `docs/*.md`。
5. **Linker + Merge**：跨仓 HTTP/MQ/gRPC 连边，写入 `federation.db`。

可用 `--dry-run` 预览抽取量而不写库：

```bash
graph-federation sync --manifest ~/work/acme/manifest.yaml --dry-run
```

### 2.4 验证与配置 MCP

```bash
graph-federation status --manifest ~/work/acme/manifest.yaml
```

输出 `ready: true` 且 `repos` 数量正确后，按 [mcp-setup.md](./mcp-setup.md) 注册 Cursor MCP server，设置 `GRAPH_FEDERATION_MANIFEST` 环境变量。

---

## 3. 日常 `sync --repo` 时机

全量 `sync` 适合首次或大规模变更；日常开发优先**按仓增量同步**：

```bash
graph-federation sync --manifest ~/work/acme/manifest.yaml --repo order-service
```

### 何时需要 sync

| 场景 | 建议命令 | 说明 |
|------|----------|------|
| 改了某仓业务代码 | `sync --repo <id>` | L1 来自 CodeGraph，需该仓 CodeGraph 已更新 |
| 新增/修改路由、Feign、MQ 消费者 | `sync --repo <id>` | 触发 L2 重新抽取 |
| 修改 `docs/*.md` 需求文档 | `sync --repo <id> --layer l3` | 仅跑 L3 层，更快 |
| 仅想刷新 CodeGraph 投影 | `sync --repo <id> --layer code` | 跳过 integration / L3 |
| 仅改抽取规则或 profile | `sync --repo <id> --layer integration` | 重跑抽取器 + Linker |
| 跨服务 impact 分析前 | `sync --repo <id>`（涉及的所有仓） | 总图 stale 会导致漏边 |
| manifest 新增仓库 | `init --repo <id>` 然后 `sync --repo <id>` | 注册新 service 节点 |

### 日常节奏（推荐）

```
改代码 → CodeGraph 自动更新子图 L1
       → 需要跨服务分析前 sync --repo <id>
       → IDE 用 federation_* 查总图
       → 仅本仓符号用 codegraph_*
```

同步日志写入 `.graph-federation/sync.log`，便于排查单仓抽取失败。

---

## 4. MCP 工具选择表

Cursor 中应同时注册 **graph-federation** 与 **user-codegraph** 两个 MCP server。Agent 按问题范围选择工具：

### 4.1 按意图选择

| 你的问题 | 优先工具 | 范围 |
|----------|----------|------|
| 符号 X 在哪、签名是什么？ | `codegraph_search` → `codegraph_node` | 本仓 |
| 谁调用了这个函数？ | `codegraph_callers` | 本仓 |
| 这个函数调用了什么？ | `codegraph_callees` | 本仓 |
| 改这个符号本仓会坏什么？ | `codegraph_impact` | 本仓 |
| 熟悉某模块 / 功能域 | `codegraph_context` | 本仓 |
| 联邦索引是否就绪？ | `federation_status` | 全局 |
| 改这个符号**跨服务**影响什么？ | `federation_impact` | 全局（L1→L2→L0） |
| 改这个 API/Topic 会影响哪些服务？ | `federation_blast` | 全局 |
| 服务 A 到服务 B 怎么连？ | `federation_path` | 全局 |
| 哪些服务共用 DB/Redis/Topic？ | `federation_shared` | 全局 |
| 需求/文档相关的服务子图 | `federation_context` | 全局 |
| 某条边的证据与置信度 | `federation_explain` | 全局 |

### 4.2 全局 vs 本仓对照

| 能力 | 本仓 `codegraph_*` | 全局 `federation_*` |
|------|-------------------|---------------------|
| 符号搜索 | ✅ 精确、秒级 | ⚠️ 文本搜索（`federation_context`） |
| 调用链 | ✅ callers/callees | ❌ 不替代 |
| Impact | ✅ 单仓符号 | ✅ 跨 L1/L2/L0 联邦 |
| 服务间路径 | ❌ | ✅ |
| 共享中间件 | ❌ | ✅ |
| HTTP/MQ 爆炸半径 | ❌ | ✅ |

**反模式：**

- 跨服务问题不要用 `codegraph_impact` 代替 `federation_impact`。
- 不要用 grep 代替 `codegraph_search` 做符号定位。
- 改文件后立刻查索引：CodeGraph watcher 有约 1 秒延迟；联邦库需先 `sync`。

### 4.3 federation_* 默认参数

- `federation_impact` / `federation_blast`：`max_depth=3`，`min_score=0.5`
- ambiguous 边全部保留；用 `federation_explain` 查看 evidence 后人工判断

---

## 5. Walkthrough：修 bug

**场景：** 订单取消接口报错，怀疑影响支付与通知服务。

### Step 1 — 本仓定位（子图）

在 order-service 工作区，Agent 调用：

```
codegraph_search("cancel_order")
codegraph_context("order cancel handler")
```

定位到符号 ID，例如 `order-service::sym:handlers.cancel_order`。

### Step 2 — 同步最新子图到总图

```bash
graph-federation sync --manifest ~/work/acme/manifest.yaml --repo order-service
```

若 payment-service 近期也有变更，一并 sync。

### Step 3 — 全局 impact（总图）

```
federation_impact(symbol_id="order-service::sym:handlers.cancel_order")
```

查看返回中 L2 层的 `http_route`、`mq` 节点及跨仓边。

### Step 4 — 处理 ambiguous 边

若某条 HTTP 连边 score 较低或标记 ambiguous：

```
federation_explain(edge_id="<edge-id>")
```

根据 evidence（源码片段、配置引用）确认是否真实依赖。

### Step 5 — 验证共享资源

```
federation_shared()
# 或按 resource_id 过滤
federation_shared(resource_id="order-db")
```

确认是否与其他服务共用 DB/Topic，避免漏测。

---

## 6. Walkthrough：新需求

**场景：** 产品要求在「订单取消」流程中增加退款通知，需评估涉及哪些服务与文档。

### Step 1 — 从文档/需求入手（总图 L3）

```
federation_context(query="order cancel refund")
```

返回与取消、退款相关的 doc/concept 节点及关联 service。

### Step 2 — 梳理服务链路

```
federation_path(from_service="web-frontend", to_service="payment-service")
federation_blast(node_id="order-service::route:POST /orders/{id}/cancel")
```

了解前端→订单→支付的调用路径，以及改 API 的爆炸半径。

### Step 3 — 本仓深入实现（子图）

在目标仓用 `codegraph_context` / `codegraph_callers` 理解现有实现，再动手改代码。

### Step 4 — 改完后增量 sync

```bash
graph-federation sync --repo order-service
graph-federation sync --repo payment-service
```

若只更新了 `docs/*.md`：

```bash
graph-federation sync --repo order-service --layer l3
```

### Step 5 — 回归验证

```
federation_impact(symbol_id="<changed-symbol>")
federation_shared(resource_id="<relevant-topic>")
```

确认新逻辑未引入意外的跨服务影响。

---

## 7. Stack Profiler：profile refresh / confirm

Stack Profiler 在每个仓的 **integration 层 sync** 时自动运行：分析目录树、lockfile、语言列表，产出 `repo-profile.json`，决定启用哪些抽取器（如 `python-fastapi`、`java-spring`、`config-env`）。

### 7.1 Profile 生命周期

| 阶段 | confidence | 含义 |
|------|------------|------|
| 首次 sync / refresh | `inferred` | LLM 或默认规则推断 |
| `profile confirm` 后 | `extracted` | 人工确认，团队可依赖 |

Profile 路径：`.graph-federation/repos/<repo-id>/repo-profile.json`

### 7.2 常用 CLI 命令

```bash
# 查看当前 profile
graph-federation profile show --manifest ~/work/acme/manifest.yaml --repo order-service

# 强制重新分析（改依赖、换框架、增删 lockfile 后）
graph-federation profile refresh --manifest ~/work/acme/manifest.yaml --repo order-service

# 人工确认 profile 正确（将 confidence 设为 extracted）
graph-federation profile confirm --manifest ~/work/acme/manifest.yaml --repo order-service
```

### 7.3 何时 refresh

- 仓库新增 `package.json` / `pyproject.toml` / `pom.xml` 等 lockfile
- 技术栈变更（如 Flask → FastAPI）
- 抽取器漏扫或误扫路由/MQ
- `stack_signal_hash` 变化（sync 时会自动触发，但 `refresh --force` 可跳过 hash 缓存）

### 7.4 何时 confirm

- 首次 onboard 新仓，人工核对 `extractors.enabled` 列表
- refresh 后确认 LLM 推断的 profile 符合实际
- 团队开启 `strict_profile: true` 时（manifest 选项），未 confirm 的仓可能被跳过

### 7.5 LLM 配置（可选）

设置环境变量以启用 LLM 辅助 profiling（失败时自动回退默认 profile）：

```bash
export GRAPH_FEDERATION_LLM_ENDPOINT="https://your-llm-endpoint/v1/profile"
export GRAPH_FEDERATION_LLM_API_KEY="..."   # 可选
```

未配置时，Profiler 按 `languages` 字段映射到默认抽取器集。

### 7.6 refresh → sync 推荐流程

```bash
# 1. 技术栈变更后强制刷新 profile
graph-federation profile refresh --manifest ~/work/acme/manifest.yaml --repo order-service

# 2. 检查输出中的 extractors.enabled
graph-federation profile show --manifest ~/work/acme/manifest.yaml --repo order-service

# 3. 确认无误
graph-federation profile confirm --manifest ~/work/acme/manifest.yaml --repo order-service

# 4. 用新 profile 重新抽取
graph-federation sync --manifest ~/work/acme/manifest.yaml --repo order-service --layer integration
```

---

## 8. CLI 速查

```bash
# 初始化
graph-federation init --manifest <path> [--repo <id>]

# 同步
graph-federation sync --manifest <path> [--repo <id>] [--layer code|integration|l3] [--dry-run]

# 状态
graph-federation status --manifest <path>

# Profile
graph-federation profile show|refresh|confirm --manifest <path> --repo <id>

# 命令行查询（不经过 MCP）
graph-federation query impact --manifest <path> --symbol <id>
graph-federation query blast --manifest <path> --node <id>
graph-federation query path --manifest <path> --from <svc> --to <svc>
graph-federation query shared --manifest <path> [--resource <id>]
graph-federation query context --manifest <path> --query "<text>"

# MCP server
graph-federation mcp
```

---

## 9. 相关文档

- [MCP 配置指南](./mcp-setup.md)
- [设计规格 §17](../../docs/superpowers/specs/2026-05-27-unified-knowledge-graph-design.md)
- [实施计划 Task 18](../../docs/superpowers/plans/2026-05-27-unified-knowledge-graph.md)
