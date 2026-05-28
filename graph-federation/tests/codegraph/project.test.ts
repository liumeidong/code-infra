import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { findCodegraphDb, projectCodegraph } from '../../src/codegraph/project.js';
import { projectRepoL1 } from '../../src/aggregator/l1-projector.js';
import type { RepoEntry } from '../../src/manifest/schema.js';

function createTempRepo(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'gf-codegraph-'));
}

function writeDb(dbPath: string, setup: (db: Database.Database) => void): void {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  setup(db);
  db.close();
}

describe('findCodegraphDb', () => {
  let repoPath: string;

  beforeEach(() => {
    repoPath = createTempRepo();
  });

  afterEach(() => {
    fs.rmSync(repoPath, { recursive: true, force: true });
  });

  it('returns graph.db when present', () => {
    const dbPath = path.join(repoPath, '.codegraph', 'graph.db');
    writeDb(dbPath, (db) => {
      db.exec('CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
    });
    expect(findCodegraphDb(repoPath)).toBe(dbPath);
  });

  it('returns codegraph.db when graph.db is missing', () => {
    const dbPath = path.join(repoPath, '.codegraph', 'codegraph.db');
    writeDb(dbPath, (db) => {
      db.exec('CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
    });
    expect(findCodegraphDb(repoPath)).toBe(dbPath);
  });

  it('prefers graph.db when both exist', () => {
    const graphDb = path.join(repoPath, '.codegraph', 'graph.db');
    const codegraphDb = path.join(repoPath, '.codegraph', 'codegraph.db');
    writeDb(graphDb, (db) => db.exec('CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)'));
    writeDb(codegraphDb, (db) => db.exec('CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)'));
    expect(findCodegraphDb(repoPath)).toBe(graphDb);
  });

  it('returns null when no codegraph db exists', () => {
    expect(findCodegraphDb(repoPath)).toBeNull();
  });
});

describe('projectCodegraph', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = createTempRepo();
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('projects symbols and calls from fallback schema', () => {
    const dbPath = path.join(tmpDir, 'fallback.db');
    writeDb(dbPath, (db) => {
      db.exec(`
        CREATE TABLE symbols (id TEXT, name TEXT, kind TEXT, file_path TEXT, line INTEGER);
        CREATE TABLE calls (caller_id TEXT, callee_id TEXT);
      `);
      db.prepare('INSERT INTO symbols VALUES (?, ?, ?, ?, ?)').run('s1', 'foo', 'function', 'src/a.ts', 10);
      db.prepare('INSERT INTO symbols VALUES (?, ?, ?, ?, ?)').run('s2', 'bar', 'function', 'src/b.ts', 20);
      db.prepare('INSERT INTO calls VALUES (?, ?)').run('s1', 's2');
    });

    const result = projectCodegraph('my-repo', dbPath);

    expect(result.errors).toEqual([]);
    expect(result.nodes).toHaveLength(2);
    expect(result.nodes[0]).toMatchObject({
      id: 'my-repo::symbol:s1',
      type: 'function',
      repoId: 'my-repo',
      layer: 'L1',
      props: { name: 'foo', filePath: 'src/a.ts', line: 10, localId: 's1' },
    });
    expect(result.edges).toHaveLength(1);
    expect(result.edges[0]).toMatchObject({
      id: 'my-repo::calls:my-repo::symbol:s1->my-repo::symbol:s2',
      type: 'calls',
      src: 'my-repo::symbol:s1',
      dst: 'my-repo::symbol:s2',
      confidence: 'extracted',
      source: 'codegraph',
      repoId: 'my-repo',
    });
  });

  it('projects nodes, files, and call edges from canonical schema', () => {
    const dbPath = path.join(tmpDir, 'canonical.db');
    writeDb(dbPath, (db) => {
      db.exec(`
        CREATE TABLE nodes (
          id TEXT PRIMARY KEY,
          kind TEXT NOT NULL,
          name TEXT NOT NULL,
          qualified_name TEXT,
          file_path TEXT NOT NULL,
          start_line INTEGER,
          end_line INTEGER,
          language TEXT NOT NULL,
          signature TEXT,
          code_hash TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        CREATE TABLE edges (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          source_id TEXT NOT NULL,
          target_id TEXT NOT NULL,
          kind TEXT NOT NULL,
          line_number INTEGER
        );
        CREATE TABLE files (
          path TEXT PRIMARY KEY,
          content_hash TEXT NOT NULL,
          language TEXT NOT NULL,
          last_indexed INTEGER NOT NULL
        );
      `);
      db.prepare(
        `INSERT INTO nodes (id, kind, name, qualified_name, file_path, start_line, end_line, language, code_hash, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run('func:src/a.ts:foo:10', 'function', 'foo', 'foo', 'src/a.ts', 10, 15, 'typescript', 'hash1', 1, 1);
      db.prepare(
        `INSERT INTO nodes (id, kind, name, qualified_name, file_path, start_line, end_line, language, code_hash, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run('func:src/b.ts:bar:20', 'function', 'bar', 'bar', 'src/b.ts', 20, 25, 'typescript', 'hash2', 1, 1);
      db.prepare('INSERT INTO edges (source_id, target_id, kind, line_number) VALUES (?, ?, ?, ?)').run(
        'func:src/a.ts:foo:10',
        'func:src/b.ts:bar:20',
        'calls',
        12,
      );
      db.prepare('INSERT INTO files (path, content_hash, language, last_indexed) VALUES (?, ?, ?, ?)').run(
        'src/a.ts',
        'filehash',
        'typescript',
        1,
      );
    });

    const result = projectCodegraph('svc-a', dbPath);

    expect(result.errors).toEqual([]);
    expect(result.nodes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'svc-a::symbol:func:src/a.ts:foo:10',
          type: 'function',
          layer: 'L1',
        }),
        expect.objectContaining({
          id: 'svc-a::file:src/a.ts',
          type: 'file',
          layer: 'L1',
          props: expect.objectContaining({ path: 'src/a.ts', language: 'typescript' }),
        }),
      ]),
    );
    expect(result.edges).toHaveLength(1);
    expect(result.edges[0]).toMatchObject({
      type: 'calls',
      src: 'svc-a::symbol:func:src/a.ts:foo:10',
      dst: 'svc-a::symbol:func:src/b.ts:bar:20',
      evidence: ['src/a.ts:12'],
    });
  });

  it('projects call edges when edges use source and target columns', () => {
    const dbPath = path.join(tmpDir, 'codegraph-v2.db');
    writeDb(dbPath, (db) => {
      db.exec(`
        CREATE TABLE nodes (
          id TEXT PRIMARY KEY,
          kind TEXT NOT NULL,
          name TEXT NOT NULL,
          qualified_name TEXT,
          file_path TEXT NOT NULL,
          language TEXT NOT NULL,
          start_line INTEGER,
          end_line INTEGER
        );
        CREATE TABLE edges (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          source TEXT NOT NULL,
          target TEXT NOT NULL,
          kind TEXT NOT NULL,
          line INTEGER
        );
      `);
      db.prepare(
        `INSERT INTO nodes (id, kind, name, qualified_name, file_path, language, start_line, end_line)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run('n1', 'function', 'foo', 'foo', 'src/a.ts', 'typescript', 10, 15);
      db.prepare(
        `INSERT INTO nodes (id, kind, name, qualified_name, file_path, language, start_line, end_line)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run('n2', 'function', 'bar', 'bar', 'src/b.ts', 'typescript', 20, 25);
      db.prepare('INSERT INTO edges (source, target, kind, line) VALUES (?, ?, ?, ?)').run(
        'n1',
        'n2',
        'calls',
        12,
      );
    });

    const result = projectCodegraph('gateway-repo', dbPath);

    expect(result.errors).toEqual([]);
    expect(result.edges).toHaveLength(1);
    expect(result.edges[0]).toMatchObject({
      type: 'calls',
      src: 'gateway-repo::symbol:n1',
      dst: 'gateway-repo::symbol:n2',
      evidence: ['src/a.ts:12'],
    });
  });

  it('returns an error when schema is unsupported', () => {
    const dbPath = path.join(tmpDir, 'empty.db');
    writeDb(dbPath, (db) => {
      db.exec('CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
    });

    const result = projectCodegraph('my-repo', dbPath);
    expect(result.nodes).toEqual([]);
    expect(result.edges).toEqual([]);
    expect(result.errors[0]?.message).toMatch(/unsupported/i);
  });
});

describe('projectRepoL1', () => {
  let repoPath: string;

  beforeEach(() => {
    repoPath = createTempRepo();
  });

  afterEach(() => {
    fs.rmSync(repoPath, { recursive: true, force: true });
  });

  it('projects repo using .codegraph/codegraph.db', async () => {
    const dbPath = path.join(repoPath, '.codegraph', 'codegraph.db');
    writeDb(dbPath, (db) => {
      db.exec(`
        CREATE TABLE symbols (id TEXT, name TEXT, kind TEXT, file_path TEXT, line INTEGER);
        CREATE TABLE calls (caller_id TEXT, callee_id TEXT);
      `);
      db.prepare('INSERT INTO symbols VALUES (?, ?, ?, ?, ?)').run('x1', 'main', 'function', 'src/main.ts', 1);
    });

    const repo: RepoEntry = {
      id: 'demo',
      path: '.',
      kind: 'backend',
      languages: ['typescript'],
      codegraph: true,
      absolutePath: repoPath,
    };

    const result = await projectRepoL1(repo);
    expect(result.errors).toEqual([]);
    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0]?.id).toBe('demo::symbol:x1');
  });

  it('returns error when codegraph db is missing', async () => {
    const repo: RepoEntry = {
      id: 'demo',
      path: '.',
      kind: 'backend',
      languages: ['typescript'],
      codegraph: true,
      absolutePath: repoPath,
    };

    const result = await projectRepoL1(repo);
    expect(result.nodes).toEqual([]);
    expect(result.edges).toEqual([]);
    expect(result.errors[0]?.file).toBe('.codegraph');
  });
});
