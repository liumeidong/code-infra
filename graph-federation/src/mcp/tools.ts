import path from 'path';
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { runStatus } from '../cli/commands/status.js';
import { getFederationDir } from '../cli/commands/init.js';
import { openFederationDb } from '../db/store.js';
import { federationImpactFromDbPath } from '../query/impact.js';
import { federationBlastFromDbPath } from '../query/blast.js';
import { federationPathFromDbPath } from '../query/path.js';
import { federationSharedFromDbPath } from '../query/shared.js';
import { federationContextFromDbPath } from '../query/context.js';

export function resolveManifestPath(): string {
  const manifest = process.env.GRAPH_FEDERATION_MANIFEST;
  if (!manifest) {
    throw new Error('GRAPH_FEDERATION_MANIFEST environment variable is required');
  }
  return manifest;
}

export function dbPathForManifest(manifestPath: string): string {
  return path.join(getFederationDir(manifestPath), 'federation.db');
}

export function textResult(data: unknown): CallToolResult {
  return {
    content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
  };
}

export function handleFederationStatus(manifestPath: string) {
  return runStatus({ manifestPath });
}

export function handleFederationImpact(
  manifestPath: string,
  args: { symbol_id: string; max_depth?: number; min_score?: number },
) {
  return federationImpactFromDbPath(dbPathForManifest(manifestPath), args.symbol_id, {
    maxDepth: args.max_depth,
    minScore: args.min_score,
  });
}

export function handleFederationBlast(
  manifestPath: string,
  args: { node_id: string; max_depth?: number; min_score?: number },
) {
  return federationBlastFromDbPath(dbPathForManifest(manifestPath), args.node_id, {
    maxDepth: args.max_depth,
    minScore: args.min_score,
  });
}

export function handleFederationPath(
  manifestPath: string,
  args: { from_service: string; to_service: string },
) {
  return federationPathFromDbPath(
    dbPathForManifest(manifestPath),
    args.from_service,
    args.to_service,
  );
}

export function handleFederationShared(
  manifestPath: string,
  args: { resource_id?: string } = {},
) {
  return federationSharedFromDbPath(dbPathForManifest(manifestPath), args.resource_id);
}

export function handleFederationContext(manifestPath: string, args: { query: string }) {
  return federationContextFromDbPath(dbPathForManifest(manifestPath), args.query);
}

export function handleFederationExplain(manifestPath: string, args: { edge_id: string }) {
  const db = openFederationDb(dbPathForManifest(manifestPath));
  try {
    const edge = db.getEdge(args.edge_id);
    if (!edge) {
      return { found: false, edge_id: args.edge_id };
    }
    return { found: true, edge };
  } finally {
    db.close();
  }
}

export function registerFederationTools(server: McpServer, manifestPath: string): void {
  server.registerTool(
    'federation_status',
    {
      description: 'Show federation initialization status and repo count',
    },
    async () => textResult(handleFederationStatus(manifestPath)),
  );

  server.registerTool(
    'federation_impact',
    {
      description: 'Symbol impact analysis across L1, L2, and federation layers',
      inputSchema: {
        symbol_id: z.string().describe('Symbol node id'),
        max_depth: z.number().optional().describe('Maximum BFS depth (default 3)'),
        min_score: z.number().optional().describe('Minimum edge score (default 0.5)'),
      },
    },
    async (args) => textResult(handleFederationImpact(manifestPath, args)),
  );

  server.registerTool(
    'federation_blast',
    {
      description: 'Blast radius from an http_route or mq node',
      inputSchema: {
        node_id: z.string().describe('Route or mq node id'),
        max_depth: z.number().optional().describe('Maximum BFS depth (default 3)'),
        min_score: z.number().optional().describe('Minimum edge score (default 0.5)'),
      },
    },
    async (args) => textResult(handleFederationBlast(manifestPath, args)),
  );

  server.registerTool(
    'federation_path',
    {
      description: 'Shortest path between two services',
      inputSchema: {
        from_service: z.string().describe('Source service id'),
        to_service: z.string().describe('Target service id'),
      },
    },
    async (args) => textResult(handleFederationPath(manifestPath, args)),
  );

  server.registerTool(
    'federation_shared',
    {
      description: 'List shared db/cache resources across repos',
      inputSchema: {
        resource_id: z.string().optional().describe('Filter by resource id'),
      },
    },
    async (args) => textResult(handleFederationShared(manifestPath, args)),
  );

  server.registerTool(
    'federation_context',
    {
      description: 'Text search over federation nodes with related edges',
      inputSchema: {
        query: z.string().describe('Search query'),
      },
    },
    async (args) => textResult(handleFederationContext(manifestPath, args)),
  );

  server.registerTool(
    'federation_explain',
    {
      description: 'Return an edge record with evidence by edge id',
      inputSchema: {
        edge_id: z.string().describe('Federation edge id'),
      },
    },
    async (args) => textResult(handleFederationExplain(manifestPath, args)),
  );
}
