# Graph Federation

Polyrepo 统一知识图谱 CLI + MCP：将各仓 CodeGraph、静态抽取器、文档语义合并为 `federation.db`，在 Cursor 内提供跨服务 impact、路径与共享中间件查询。

## 快速开始

### 1. 安装与构建

```bash
cd graph-federation
npm install
npm run build
```

### 2. 准备 manifest

在 org 根目录创建 `manifest.yaml`（参考 `fixtures/polyrepo-mini/manifest.yaml`）：

```yaml
version: 1
org: acme
root: .
repos:
  - id: order-service
    path: order-service
    kind: backend
    languages: [python]
```

### 3. 初始化各仓 CodeGraph（推荐）

```bash
cd order-service && npx @colbymchenry/codegraph init
```

### 4. 初始化联邦工作区

```bash
graph-federation init --manifest ~/work/acme/manifest.yaml
graph-federation sync --manifest ~/work/acme/manifest.yaml
graph-federation status --manifest ~/work/acme/manifest.yaml
```

### 5. 配置 Cursor MCP

设置环境变量 `GRAPH_FEDERATION_MANIFEST` 指向 manifest 绝对路径，详见 [docs/mcp-setup.md](./docs/mcp-setup.md)。

## 日常使用

```bash
# 改完某仓代码后，同步到总图
graph-federation sync --manifest ~/work/acme/manifest.yaml --repo order-service

# 查看 / 刷新 / 确认 Stack Profiler profile
graph-federation profile show --manifest ~/work/acme/manifest.yaml --repo order-service
graph-federation profile refresh --manifest ~/work/acme/manifest.yaml --repo order-service
graph-federation profile confirm --manifest ~/work/acme/manifest.yaml --repo order-service
```

- **本仓符号、调用链** → Cursor 中用 `codegraph_*` MCP 工具
- **跨服务 impact、路径、共享 DB/Topic** → 用 `federation_*` MCP 工具

## 文档

| 文档 | 内容 |
|------|------|
| [docs/usage.md](./docs/usage.md) | 完整开发者指南：子图 vs 总图、init/sync 流程、MCP 工具选择、修 bug / 新需求 walkthrough |
| [docs/mcp-setup.md](./docs/mcp-setup.md) | Cursor MCP 注册与可用工具列表 |

## 开发

```bash
npm test          # 运行测试
npm run dev -- status --manifest fixtures/polyrepo-mini/manifest.yaml
```

## 架构概要

```
各仓子图                     总图
.codegraph/ (L1)     ──sync──►  .graph-federation/federation.db
抽取器 (L2/L0)       ──sync──►       ▲
docs/*.md (L3)       ──sync──►       │
repo-profile.json    ──sync──►  Aggregator + Linker
```

设计规格：`docs/superpowers/specs/2026-05-27-unified-knowledge-graph-design.md`
