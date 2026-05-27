#!/usr/bin/env node
import { Command } from 'commander';
import { runInit } from './cli/commands/init.js';
import { runStatus } from './cli/commands/status.js';
import { runSync } from './cli/commands/sync.js';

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

program.parse();
