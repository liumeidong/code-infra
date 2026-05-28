# Graph Federation

Polyrepo 统一知识图谱 CLI + MCP：将各仓 CodeGraph、静态抽取器、文档语义合并为 `federation.db`，在 Cursor 内提供跨服务 impact、路径与共享中间件查询。

## 快速开始

### 1. 安装与构建

需要 **x64 Node.js**（与运行 CLI 的版本一致，推荐 20+）。`better-sqlite3` 是原生模块，安装时会按当前 `node` 下载/编译对应二进制。

```bash
cd graph-federation
npm install
npm run build
npm link          # 可选：全局安装 CLI
```

**Windows 常见问题**：若 `graph-federation` 报错 `better_sqlite3.node is not a valid Win32 application` 或 `NODE_MODULE_VERSION` 不匹配，通常是 **Node 架构/版本不一致**（例如 Nodist 32 位 Node 20 与系统 64 位 Node 24 混用）。

```powershell
# 1. 确认当前 node 版本与架构（应与日常开发一致）
node -p "process.arch + ' ' + process.version"

# 2. 在 graph-federation 目录重装原生依赖
cd graph-federation
npm install

# 3. 若曾用 Nodist 32 位 node 做过 npm link，先卸载再重装
npm uninstall -g @acme/graph-federation --prefix "D:\Program Files (x86)\Nodist\bin"
npm link

# 4. 确保 PATH 里 `node` 指向同一套 x64 安装，再运行 sync
graph-federation sync --manifest manifest.yaml --layer l3
```

**NODE_MODULE_VERSION 不匹配**（`better_sqlite3.node was compiled against... 127... requires... 137`）：说明 **运行 `graph-federation` 的 Node 版本** 与 **编译 better-sqlite3 时的 Node** 不一致。

```powershell
# 1. 查看 graph-federation 实际使用的 Node
node -p "process.version + ' modules=' + process.versions.modules"

# 2. 停掉所有 graph-federation serve（否则 rebuild 会 EBUSY 锁文件）
#    Ctrl+C 或结束占用 9473 端口的 node 进程

# 3. 用【同一个】 node 重装原生模块（把 Node 24 放在 PATH 最前）
$env:Path = "D:\Program Files\nodejs;" + $env:Path
cd graph-federation
npm rebuild better-sqlite3

# 4. 再次 serve（manifest 建议用绝对路径）
cd D:\test\agent-platform\agent-platform
graph-federation serve --manifest D:\test\agent-platform\agent-platform\manifest.yaml
```

常见原因：`npm install` 在 Cursor 内置 Node 22 下执行，但终端里 `graph-federation` 走的是 `D:\Program Files\nodejs` 的 Node 24。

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

### Web UI

本地浏览器查看服务级拓扑、管理 manifest 与各仓 sync 状态（仅监听 `127.0.0.1`）：

```bash
# 先 init + sync，再启动 UI
graph-federation init --manifest path/to/manifest.yaml
graph-federation sync --manifest path/to/manifest.yaml
graph-federation serve --manifest path/to/manifest.yaml
# 打开 http://127.0.0.1:9473
```

开发模式（前后端分离，Vite 热更新）：

```bash
# 终端 1：API + 静态资源
graph-federation serve --manifest fixtures/polyrepo-mini/manifest.yaml

# 终端 2：Vite dev server（代理 /api）
npm run dev:web
```

页面：概览 | 图谱 | 仓库 | 设置。改代码或 sync 后，在 UI 点「刷新」更新图谱。

设计规格：`docs/superpowers/specs/2026-05-27-graph-federation-web-ui-design.md`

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
