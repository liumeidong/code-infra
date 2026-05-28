# 统一知识图谱（Graph Federation）设计规格

**日期：** 2026-05-27  
**状态：** 已批准 — 实施计划见 `docs/superpowers/plans/2026-05-27-unified-knowledge-graph.md`  
**范围：** Phase A — IDE/MCP 本地联邦图谱（后续可扩展 Web 平台与 CI）

---

## 1. 背景与目标

### 1.1 问题

Polyrepo 中型团队（约 11–30 个后端 + 1–2 个前端）在无统一 OpenAPI/Proto 契约的情况下，修 bug 和评估新需求时难以回答：

- 改某个函数/API 会影响哪些服务？
- 哪些服务共用同一 DB、Topic、Redis？
- 文档描述的依赖是否与代码一致？

### 1.2 目标

构建**统一知识图谱**，覆盖前端、后端微服务、中间件，通过**单一 Federation MCP** 在 IDE 内提供全局影响面与路径查询。

### 1.3 分阶段交付

| 阶段 | 能力 | 本期 |
|------|------|------|
| **A** | IDE / Cursor + MCP | ✅ |
| **B** | Web 可视化平台 | 路线图 |
| **C** | CI PR 影响分析 | 路线图 |

### 1.4 已确认约束

| 维度 | 选择 |
|------|------|
| 仓库形态 | Polyrepo，中型规模 |
| 集成方式 | 主 REST，辅 MQ + gRPC |
| 契约 | 无统一契约，代码字符串 + 各仓 `docs/*.md` |
| 技术栈 | 主 Python，辅 TypeScript/Node+React、Java/Spring Boot |
| 中间件 | 第一期全部进图（MQ、缓存、DB、网关、注册发现、对象存储/搜索） |
| 仓库管理 | 目前较乱；采用 `manifest.yaml` + 统一父目录规范化 |
| 架构方案 | **方案三：混合分层联邦图** |
| L1 工具 | **CodeGraph**（不替换为 Graphify） |
| L3 工具 | **Graphify 或轻量 Markdown Parser** |
| L2/L0 | Builtin 固定规则 + **Stack Profiler 模型动态 profile** |

---

## 2. 架构总览

```
开发者 IDE (Cursor)
        │
        ▼
Federation MCP Server
        │
        ▼
federation.db ◄── Aggregator ◄── 每仓产出
                    │
        ┌───────────┼───────────┬───────────┐
        ▼           ▼           ▼           ▼
    CodeGraph    L2/L0       L3 docs    repo-profile
    (L1)        extractors   layer      (Stack Profiler)
```

### 2.1 四层模型

| 层 | 名称 | 工具/机制 | 置信度 |
|----|------|-----------|--------|
| **L1** | 代码层 | CodeGraph（每仓 SQLite） | 高（extracted） |
| **L2** | 集成层 | 静态抽取 + 跨库 Linker | extracted / inferred / ambiguous |
| **L0** | 基础设施层 | 配置+ORM 抽取 | 主要为 extracted |
| **L3** | 语义层 | 轻量 MD Parser（默认）/ Graphify deep | inferred |

### 2.2 设计原则

- **写路径单一**：仅通过 Federation MCP 查询。
- **建路径分层**：每仓独立产出 → Aggregator 合并。
- **边必带置信度与 evidence**。
- **本地优先**：第一期数据不出本机。

---

## 3. 仓库注册

### 3.1 目录布局

```
~/work/<org>/
├── manifest.yaml
├── .graph-federation/
│   ├── federation.db
│   ├── sync.log
│   ├── sync.jsonl
│   ├── staging/
│   └── l3-cache/{repo-id}/
├── order-service/
│   ├── .codegraph/
│   └── docs/
├── payment-service/
└── web-frontend/
```

### 3.2 manifest.yaml

```yaml
version: 1
org: acme
root: ~/work/acme

repos:
  - id: order-service
    path: order-service
    kind: backend
    languages: [python]
    codegraph: true

  - id: web-app
    path: web-frontend
    kind: frontend
    languages: [typescript]
    codegraph: true

# 可选
strict_profile: false
env_map:
  PAYMENT_BASE_URL: payment-service
```

| 字段 | 用途 |
|------|------|
| `id` | 全局服务名，跨库边锚点 |
| `path` | 相对 `root` 的路径 |
| `kind` | frontend / backend / infra |
| `languages` | Builtin 插件兜底 |
| `profile_override` | 人工 profile，优先级高于模型 |

---

## 4. 统一数据模型

### 4.1 全局 ID

```
{repo_id}::{local_id}
# 例：order-service::symbol:src.orders.api.OrderService.cancel
```

### 4.2 节点类型

| type | 层 | 示例 |
|------|-----|------|
| service, repo | 元 | order-service |
| symbol, file | L1 | OrderService.cancel |
| http_route, http_client | L2 | POST /api/v1/orders/:id/cancel |
| grpc_method | L2 | payment.Payment/Refund |
| mq_topic | L2 | order.cancelled |
| db, table, cache, gateway, registry_entry, bucket, index | L0 | postgres://orders_db |
| concept, doc | L3 | 订单取消流程 |

### 4.3 边类型

| type | 含义 |
|------|------|
| calls | L1 符号调用 |
| defines_route | 符号实现路由 |
| http_calls, grpc_calls | 跨服务调用 |
| publishes, subscribes | MQ |
| reads, writes, uses_cache, routes_via, registers_as, uses_storage, uses_search | L0 |
| documents, relates_to, implements | L3 |

### 4.4 边元数据

```yaml
confidence: extracted | inferred | ambiguous
source: codegraph | static-* | graphify | profiler | manual
evidence: ["path:line", ...]
score: 0.0-1.0
```

---

## 5. Stack Profiler（模型动态规则）

### 5.1 职责

在**内置固定规则**之上，仓库 init 或依赖变更时，用 LLM 分析技术栈，生成 `repo-profile.json`，动态启用插件与补充 pattern。

### 5.2 触发时机

| 事件 | 动作 |
|------|------|
| `init --repo <id>` | 必跑 |
| `sync` | 仅栈信号 hash 变化时重跑 |
| `profile refresh --repo <id>` | 手动 |

**栈信号 hash 输入：** pyproject.toml、package.json、pom.xml、docker-compose、目录 tree L2 等。

### 5.3 输出 repo-profile.json

- `extractors.enabled` / `disabled`：从 Builtin 注册表勾选
- `patterns`：补充正则等（内部 SDK、非标准封装）
- `env_map_suggestions`：环境变量 → 服务 id
- `confidence: inferred` 直至 `profile confirm`

### 5.4 合并策略

```
最终配置 = Builtin(languages) ∪ profile.enabled − profile.disabled ∪ profile.patterns
```

- 模型插件 id 非法 → 丢弃并 warning
- `profile_override` > 模型 profile > manifest 默认

### 5.5 安全

- 仅发送依赖清单 + 目录骨架 + 少量采样代码
- JSON Schema 校验输出，失败回退 manifest 默认
- 相同 hash 跳过 LLM

---

## 6. L2/L0 静态抽取器（Builtin）

### 6.1 插件架构

- **Language Plugin**：Python（优先）、TypeScript/Nest+React、Java/Spring
- **Config Plugin**：跨语言 YAML/env/docker/k8s/nginx

### 6.2 Python（主）

- **REST 服务端**：FastAPI、Flask、Django urlpatterns
- **REST 客户端**：requests、httpx、aiohttp、env+path
- **gRPC**：pb2_grpc stub
- **MQ**：Kafka、Celery、RabbitMQ
- **ORM**：SQLAlchemy → table 边

### 6.3 TypeScript

- **后端**：NestJS、Express
- **前端**：axios、fetch → http_client
- **MQ/gRPC**：kafkajs、@grpc/grpc-js

### 6.4 Java

- **REST**：Spring MVC mapping
- **客户端**：Feign（name→service）、RestTemplate/WebClient
- **MQ**：@KafkaListener、KafkaTemplate
- **ORM**：JPA @Table

### 6.5 L0 配置扫描

| 中间件 | 配置来源 |
|--------|----------|
| DB | DATABASE_URL, spring.datasource |
| Redis | REDIS_URL, spring.redis |
| 网关 | nginx, kong |
| 注册发现 | nacos, consul, k8s service |
| 存储/搜索 | S3/MinIO, Elasticsearch |

---

## 7. Aggregator 与跨库链接

### 7.1 同步流水线

1. 读 manifest，校验路径
2. 每仓并行（≤4）：CodeGraph 增量 → Profiler（若需）→ L2/L0 抽取 → L3
3. 串行 Aggregator：upsert → Linker → 提交事务
4. 输出摘要

### 7.2 Linker 规则

| 类型 | 匹配键 |
|------|--------|
| HTTP | method + 规范化 path；Feign name / env_map |
| gRPC | Service + Method |
| MQ | topic 精确匹配 |
| L0 | 同一 DSN+table → federation_shared |
| L3→L2 | 文档中的服务名/API/topic 与静态边交叉验证 |

**路径规范化：** `{id}` → `:id`，去尾斜杠。

### 7.3 冲突处理

- 重复边：合并 evidence，取最高 score
- extracted 优先于 inferred
- ambiguous：**全部保留**，查询展示 top N

### 7.4 L3 双轨

| 轨道 | 场景 |
|------|------|
| 轻量 Parser | 默认，`docs/*.md` 变更 |
| Graphify deep | `--l3 deep` 或 init |

---

## 8. Federation MCP API

| 工具 | 用途 |
|------|------|
| federation_status | 索引状态、profile 是否 stale |
| federation_context | 需求/领域相关子图 |
| federation_impact | 改符号的全局影响（L1→L2→L0） |
| federation_blast | 改 API/Topic 的影响 |
| federation_path | 两服务间最短路径 |
| federation_shared | 共用 DB/Topic/Redis |
| federation_explain | 边的 evidence |
| federation_profile_show / refresh / confirm | Profile 管理 |

**查询默认：** max_depth=3，min_score=0.5。

---

## 9. CLI 命令一览

```bash
# 初始化
graph-federation init --manifest ~/work/acme/manifest.yaml
graph-federation init --repo order-service

# 同步
graph-federation sync
graph-federation sync --repo order-service
graph-federation sync --layer code|integration|l3
graph-federation sync --dry-run
graph-federation sync --l3 deep
graph-federation sync --recover

# Profile
graph-federation profile show --repo order-service
graph-federation profile refresh --repo order-service
graph-federation profile confirm --repo order-service

# 测试（金仓）
graph-federation test
graph-federation test-impact --symbol order-service::...

# 各仓 CodeGraph
cd order-service && codegraph init
```

---

## 10. 工具安装衔接

| 组件 | 安装 |
|------|------|
| CodeGraph | `npx @colbymchenry/codegraph init` 每仓 |
| Graphify | `uv tool install graphifyy` 或 pip（仅 L3 deep） |
| Graph Federation | 本期新建 CLI + MCP（本规格实施对象） |

**Cursor MCP 配置：** 注册 `graph-federation` server，与现有 `user-codegraph` 并存；Agent 优先调用 federation_* 工具。

---

## 11. 错误处理

| 级别 | 行为 |
|------|------|
| FATAL | manifest/权限错误，退出码 2 |
| REPO_SKIP | 单仓路径缺失，跳过 |
| EXTRACT_WARN | 单文件失败，继续 |
| PROFILER_FAIL | 回退默认 profile |
| LINK_PARTIAL | 完成 sync，status 标黄 |

日志：`.graph-federation/sync.log` + `sync.jsonl`。  
一致性：staging + 事务 swap；`sync --recover` 重放。

---

## 12. 测试策略

- **单元：** 路径规范化、Linker、Profile Schema、抽取器 fixture
- **集成：** `fixtures/polyrepo-mini/`（3 后端 + 1 前端）快照测试
- **指标（CI 二期）：** 金边召回 100%，误连 <5%

---

## 13. 实施流水线（Phase A）

| 阶段 | 内容 | 验收 |
|------|------|------|
| P0 | manifest + CLI + federation_status | 30 仓可注册 |
| P0.5 | Stack Profiler | 每仓 repo-profile.json |
| P1 | L1 CodeGraph 联邦投影 + federation_impact（仓内） | 改符号可查本仓影响 |
| P2 | L2 REST + 前端 | 核心 HTTP 链可查 |
| P3 | L2 MQ + gRPC | topic/stub 可查 |
| P4 | L0 全部中间件 | federation_shared 可用 |
| P5 | L3 + federation_context | 需求可关联服务 |

---

## 14. 路线图（Phase B/C）

- **B：** federation.db → Neo4j / Web UI
- **C：** PR diff → federation_impact → 必测服务评论
- **运行时：** Jaeger 验证静态边，提升 score

---

## 15. 工具选型结论（CodeGraph vs Graphify）

| 层级 | 选型 | 理由 |
|------|------|------|
| L1 | CodeGraph | 符号级 impact/callers，IDE 秒级增量 |
| L2/L0 | 自研静态 + Profiler | 无契约场景准确度上限 |
| L3 | Graphify/轻量 Parser | 文档语义；不替代 L1 |

Graphify 完全替换 CodeGraph 会丢失精确 `impact`，且 30 仓 LLM 成本高，不适合 Phase A 日常索引。

---

## 16. 开放问题（实施前可选确认）

1. 配置仅在独立 infra 仓时，manifest 增加 `kind: infra` 仓扫描。
2. `strict_profile: true` 是否作为团队默认（当前默认 false）。
3. Graph Federation 包名与发布方式（内部 npm / 单机 binary）。

---

## 17. 子图与总图使用说明

| | **子图（每仓）** | **总图（联邦）** |
|--|----------------|----------------|
| 存储 | `.codegraph/`、`staging/extracted.json`、`repo-profile.json` | `.graph-federation/federation.db` |
| 写入 | CodeGraph watcher、抽取器、Profiler | 仅 Aggregator（`sync`） |
| 读取场景 | 本仓符号、调试抽取规则 | 跨服务 impact、路径、共享中间件 |

**日常节奏：** 改代码 → CodeGraph 自动更新子图 L1 → 需要跨服务分析前 `graph-federation sync --repo <id>` → IDE 用 `federation_*` 查总图；仅本仓符号可用 `codegraph_*`。

**修 bug：** `codegraph_search` 定位 → `federation_impact` 查全局 → `federation_explain` 处理 ambiguous。

**新需求：** `federation_context` → `federation_path` / `federation_blast`。

---

*本规格经 brainstorming 评审通过；实施计划见 plans/2026-05-27-unified-knowledge-graph.md。*
