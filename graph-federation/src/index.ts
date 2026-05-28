#!/usr/bin/env node
import { Command } from 'commander';
import { runInit } from './cli/commands/init.js';
import { runStatus } from './cli/commands/status.js';
import { runSync } from './cli/commands/sync.js';
import {
  runProfileConfirm,
  runProfileRefresh,
  runProfileShow,
} from './cli/commands/profile.js';
import {
  runQueryImpact,
  runQueryBlast,
  runQueryPath,
  runQueryShared,
  runQueryContext,
} from './cli/commands/query.js';
import { runServe } from './cli/commands/serve.js';
import { startMcpServer } from './mcp/server.js';

const program = new Command();
program.name('graph-federation').version('0.1.0');

program
  .command('init')
  .description('Initialize federation workspace from manifest')
  .requiredOption('--manifest <path>', 'Path to manifest.yaml')
  .option('--repo <id>', 'Initialize a single repo service node')
  .action((options: { manifest: string; repo?: string }) => {
    const result = runInit({ manifestPath: options.manifest, repoId: options.repo });
    console.log(JSON.stringify(result));
  });

program
  .command('status')
  .description('Show federation status')
  .requiredOption('--manifest <path>', 'Path to manifest.yaml')
  .action((options: { manifest: string }) => {
    console.log(JSON.stringify(runStatus({ manifestPath: options.manifest })));
  });

const profile = program.command('profile').description('Stack profiler repo profiles');

profile
  .command('show')
  .description('Show repo profile')
  .requiredOption('--manifest <path>', 'Path to manifest.yaml')
  .requiredOption('--repo <id>', 'Repo id')
  .action(async (options: { manifest: string; repo: string }) => {
    console.log(JSON.stringify(await runProfileShow({ manifestPath: options.manifest, repoId: options.repo }), null, 2));
  });

profile
  .command('refresh')
  .description('Force refresh repo profile')
  .requiredOption('--manifest <path>', 'Path to manifest.yaml')
  .requiredOption('--repo <id>', 'Repo id')
  .action(async (options: { manifest: string; repo: string }) => {
    console.log(JSON.stringify(await runProfileRefresh({ manifestPath: options.manifest, repoId: options.repo }), null, 2));
  });

profile
  .command('confirm')
  .description('Confirm repo profile (sets confidence to extracted)')
  .requiredOption('--manifest <path>', 'Path to manifest.yaml')
  .requiredOption('--repo <id>', 'Repo id')
  .action(async (options: { manifest: string; repo: string }) => {
    console.log(JSON.stringify(await runProfileConfirm({ manifestPath: options.manifest, repoId: options.repo }), null, 2));
  });

program
  .command('sync')
  .description('Extract, stage, and merge federation graph')
  .requiredOption('--manifest <path>', 'Path to manifest.yaml')
  .option('--repo <id>', 'Sync a single repo')
  .option('--layer <layer>', 'Pipeline layer: code, integration, or l3')
  .option('--dry-run', 'Run extraction without writing staging or DB', false)
  .action(async (options: { manifest: string; repo?: string; layer?: string; dryRun?: boolean }) => {
    const result = await runSync({
      manifestPath: options.manifest,
      repoId: options.repo,
      layer: options.layer as 'code' | 'integration' | 'l3' | undefined,
      dryRun: options.dryRun,
    });
    console.log(JSON.stringify(result));
  });

const query = program.command('query').description('Federation graph queries');

query
  .command('impact')
  .description('Symbol impact analysis (L1 → L2 → federation)')
  .requiredOption('--manifest <path>', 'Path to manifest.yaml')
  .requiredOption('--symbol <id>', 'Symbol node id')
  .option('--max-depth <n>', 'Maximum BFS depth', '3')
  .option('--min-score <n>', 'Minimum edge score', '0.5')
  .action((options: { manifest: string; symbol: string; maxDepth: string; minScore: string }) => {
    console.log(
      JSON.stringify(
        runQueryImpact({
          manifestPath: options.manifest,
          symbol: options.symbol,
          maxDepth: Number(options.maxDepth),
          minScore: Number(options.minScore),
        }),
        null,
        2,
      ),
    );
  });

query
  .command('blast')
  .description('Blast radius from http_route or mq node')
  .requiredOption('--manifest <path>', 'Path to manifest.yaml')
  .requiredOption('--node <id>', 'Route or mq node id')
  .option('--max-depth <n>', 'Maximum BFS depth', '3')
  .option('--min-score <n>', 'Minimum edge score', '0.5')
  .action((options: { manifest: string; node: string; maxDepth: string; minScore: string }) => {
    console.log(
      JSON.stringify(
        runQueryBlast({
          manifestPath: options.manifest,
          node: options.node,
          maxDepth: Number(options.maxDepth),
          minScore: Number(options.minScore),
        }),
        null,
        2,
      ),
    );
  });

query
  .command('path')
  .description('Shortest path between two services')
  .requiredOption('--manifest <path>', 'Path to manifest.yaml')
  .requiredOption('--from <service>', 'Source service id')
  .requiredOption('--to <service>', 'Target service id')
  .action((options: { manifest: string; from: string; to: string }) => {
    console.log(
      JSON.stringify(
        runQueryPath({
          manifestPath: options.manifest,
          from: options.from,
          to: options.to,
        }),
        null,
        2,
      ),
    );
  });

query
  .command('shared')
  .description('List shared db/cache resources')
  .requiredOption('--manifest <path>', 'Path to manifest.yaml')
  .option('--resource <id>', 'Filter by resource id')
  .action((options: { manifest: string; resource?: string }) => {
    console.log(
      JSON.stringify(
        runQueryShared({
          manifestPath: options.manifest,
          resource: options.resource,
        }),
        null,
        2,
      ),
    );
  });

query
  .command('context')
  .description('Text search over federation nodes')
  .requiredOption('--manifest <path>', 'Path to manifest.yaml')
  .requiredOption('--query <text>', 'Search query')
  .action((options: { manifest: string; query: string }) => {
    console.log(
      JSON.stringify(
        runQueryContext({
          manifestPath: options.manifest,
          query: options.query,
        }),
        null,
        2,
      ),
    );
  });

program
  .command('mcp')
  .description('Start stdio MCP server for federation graph queries')
  .action(async () => {
    await startMcpServer();
  });

program
  .command('serve')
  .description('Start local Web UI (127.0.0.1 only)')
  .requiredOption('--manifest <path>', 'Path to manifest.yaml')
  .option('--port <n>', 'Port', '9473')
  .action(async (options: { manifest: string; port: string }) => {
    await runServe({ manifestPath: options.manifest, port: Number(options.port) });
  });

program.parse();
