# Graph Federation MCP Setup

The `graph-federation mcp` command starts a stdio MCP server that exposes federation graph query tools to Cursor and other MCP clients.

## Prerequisites

1. Initialize and sync your federation workspace:

```bash
graph-federation init --manifest path/to/manifest.yaml
graph-federation sync --manifest path/to/manifest.yaml
```

2. Set `GRAPH_FEDERATION_MANIFEST` to the absolute path of your `manifest.yaml`.

## Cursor configuration

Add this to `.cursor/mcp.json` (or your user-level MCP config):

```json
{
  "mcpServers": {
    "graph-federation": {
      "command": "node",
      "args": ["/absolute/path/to/graph-federation/dist/index.js", "mcp"],
      "env": {
        "GRAPH_FEDERATION_MANIFEST": "/absolute/path/to/manifest.yaml"
      }
    }
  }
}
```

For local development without building:

```json
{
  "mcpServers": {
    "graph-federation": {
      "command": "npx",
      "args": ["tsx", "/absolute/path/to/graph-federation/src/index.ts", "mcp"],
      "env": {
        "GRAPH_FEDERATION_MANIFEST": "/absolute/path/to/manifest.yaml"
      }
    }
  }
}
```

## Available tools

| Tool | Description |
|------|-------------|
| `federation_status` | Federation init status and repo count |
| `federation_impact` | Symbol impact analysis (`symbol_id`, optional `max_depth`, `min_score`) |
| `federation_blast` | Blast radius from route/mq node (`node_id`) |
| `federation_path` | Shortest path between services (`from_service`, `to_service`) |
| `federation_shared` | Shared db/cache resources (optional `resource_id`) |
| `federation_context` | Text search over nodes (`query`) |
| `federation_explain` | Edge record with evidence (`edge_id`) |
