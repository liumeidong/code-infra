#!/usr/bin/env node
import { Command } from 'commander';
import { runInit } from './cli/commands/init.js';
import { runStatus } from './cli/commands/status.js';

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

program.parse();
