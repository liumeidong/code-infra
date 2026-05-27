#!/usr/bin/env node
import { Command } from 'commander';
const program = new Command();
program.name('graph-federation').version('0.1.0');
program.command('status').description('Show federation status').action(() => {
  console.log(JSON.stringify({ ready: false, reason: 'not initialized' }));
});
program.parse();
