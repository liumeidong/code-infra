import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sqliteDir = join(root, 'node_modules', 'better-sqlite3');
const prebuild = join(root, 'node_modules', 'prebuild-install', 'bin.js');

if (!existsSync(sqliteDir) || !existsSync(prebuild)) {
  process.exit(0);
}

const result = spawnSync(process.execPath, [prebuild], {
  cwd: sqliteDir,
  stdio: 'inherit',
});

if (result.status !== 0) {
  process.exit(result.status ?? 1);
}
