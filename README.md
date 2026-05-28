# code-infra

统一知识图谱基础设施（Graph Federation）工程根目录。

## 目录

| 路径 | 说明 |
|------|------|
| `graph-federation/` | CLI + MCP 主工程（`npm install` / `npm run build`） |
| `docs/superpowers/specs/` | 设计规格 |
| `docs/superpowers/plans/` | 实施计划 |

## 快速开始

```powershell
cd D:\test\code-infra\graph-federation
npm install
npm run build
node dist/index.js init --manifest fixtures/polyrepo-mini/manifest.yaml
node dist/index.js sync --manifest fixtures/polyrepo-mini/manifest.yaml
```

详细说明见 `graph-federation/README.md` 与 `graph-federation/docs/usage.md`。

## Cursor MCP

`GRAPH_FEDERATION_MANIFEST` 示例：

```
D:\test\code-infra\graph-federation\fixtures\polyrepo-mini\manifest.yaml
```

MCP 配置见 `graph-federation/docs/mcp-setup.md`。
