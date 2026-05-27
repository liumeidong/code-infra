import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { registerFederationTools, resolveManifestPath } from './tools.js';

export async function startMcpServer(): Promise<void> {
  const manifestPath = resolveManifestPath();
  const server = new McpServer({
    name: 'graph-federation',
    version: '0.1.0',
  });

  registerFederationTools(server, manifestPath);

  const transport = new StdioServerTransport();
  await server.connect(transport);
}
