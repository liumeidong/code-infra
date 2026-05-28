import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
import type { ExtractResult } from '../extractors/types.js';
import type { FederationEdge } from '../types/edge.js';
import type { FederationNode } from '../types/node.js';

const CODEGRAPH_DIR = '.codegraph';
const DB_CANDIDATES = ['graph.db', 'codegraph.db'] as const;

type SchemaKind = 'nodes-edges' | 'symbols-calls';

interface TableInfoRow {
  name: string;
}

function hasTable(db: Database.Database, tableName: string): boolean {
  const row = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(tableName) as { name: string } | undefined;
  return row !== undefined;
}

function tableColumns(db: Database.Database, tableName: string): Set<string> {
  const rows = db.pragma(`table_info(${tableName})`) as TableInfoRow[];
  return new Set(rows.map((row) => row.name));
}

function pickEdgeColumn(columns: Set<string>, candidates: string[]): string | null {
  for (const candidate of candidates) {
    if (columns.has(candidate)) {
      return candidate;
    }
  }
  return null;
}

function detectSchema(db: Database.Database): SchemaKind | null {
  if (hasTable(db, 'nodes')) {
    return 'nodes-edges';
  }
  if (hasTable(db, 'symbols')) {
    return 'symbols-calls';
  }
  return null;
}

export function findCodegraphDb(repoPath: string): string | null {
  const codegraphDir = path.join(repoPath, CODEGRAPH_DIR);
  for (const candidate of DB_CANDIDATES) {
    const dbPath = path.join(codegraphDir, candidate);
    if (fs.existsSync(dbPath)) {
      return dbPath;
    }
  }
  return null;
}

function symbolNodeId(repoId: string, localId: string): string {
  return `${repoId}::symbol:${localId}`;
}

function fileNodeId(repoId: string, filePath: string): string {
  const normalized = filePath.split(path.sep).join('/');
  return `${repoId}::file:${normalized}`;
}

function callEdgeId(repoId: string, src: string, dst: string): string {
  return `${repoId}::calls:${src}->${dst}`;
}

function makeSymbolNode(
  repoId: string,
  localId: string,
  kind: string,
  props: Record<string, unknown>,
): FederationNode {
  return {
    id: symbolNodeId(repoId, localId),
    type: kind,
    repoId,
    layer: 'L1',
    props: { localId, ...props },
  };
}

function makeFileNode(
  repoId: string,
  filePath: string,
  props: Record<string, unknown>,
): FederationNode {
  const normalized = filePath.split(path.sep).join('/');
  return {
    id: fileNodeId(repoId, normalized),
    type: 'file',
    repoId,
    layer: 'L1',
    props: { path: normalized, ...props },
  };
}

function makeCallEdge(
  repoId: string,
  src: string,
  dst: string,
  evidence: string[],
): FederationEdge {
  return {
    id: callEdgeId(repoId, src, dst),
    type: 'calls',
    src,
    dst,
    confidence: 'extracted',
    source: 'codegraph',
    evidence,
    score: 1,
    repoId,
  };
}

function projectSymbolsCallsSchema(
  db: Database.Database,
  repoId: string,
): Pick<ExtractResult, 'nodes' | 'edges'> {
  const nodes: FederationNode[] = [];
  const edges: FederationEdge[] = [];
  const symbolColumns = tableColumns(db, 'symbols');

  const nameCol = symbolColumns.has('name') ? 'name' : null;
  const kindCol = symbolColumns.has('kind') ? 'kind' : null;
  const fileCol = symbolColumns.has('file_path') ? 'file_path' : null;
  const lineCol = symbolColumns.has('line')
    ? 'line'
    : symbolColumns.has('start_line')
      ? 'start_line'
      : null;

  const selectCols = ['id', nameCol, kindCol, fileCol, lineCol].filter(Boolean).join(', ');
  const symbolRows = db.prepare(`SELECT ${selectCols} FROM symbols`).all() as Record<string, unknown>[];

  const knownSymbolIds = new Set<string>();
  for (const row of symbolRows) {
    const localId = String(row.id);
    knownSymbolIds.add(localId);
    nodes.push(
      makeSymbolNode(repoId, localId, String(row[kindCol ?? 'kind'] ?? 'symbol'), {
        ...(nameCol ? { name: row[nameCol] } : {}),
        ...(fileCol ? { filePath: row[fileCol] } : {}),
        ...(lineCol && row[lineCol] != null ? { line: row[lineCol] } : {}),
      }),
    );
  }

  const callColumns = tableColumns(db, 'calls');
  const callerCol = callColumns.has('caller_id') ? 'caller_id' : 'source_id';
  const calleeCol = callColumns.has('callee_id') ? 'callee_id' : 'target_id';
  const callRows = db.prepare(`SELECT ${callerCol}, ${calleeCol} FROM calls`).all() as Record<
    string,
    unknown
  >[];

  for (const row of callRows) {
    const callerId = String(row[callerCol]);
    const calleeId = String(row[calleeCol]);
    if (!knownSymbolIds.has(callerId) || !knownSymbolIds.has(calleeId)) {
      continue;
    }
    const src = symbolNodeId(repoId, callerId);
    const dst = symbolNodeId(repoId, calleeId);
    edges.push(makeCallEdge(repoId, src, dst, []));
  }

  return { nodes, edges };
}

function projectNodesEdgesSchema(
  db: Database.Database,
  repoId: string,
): Pick<ExtractResult, 'nodes' | 'edges'> {
  const nodes: FederationNode[] = [];
  const edges: FederationEdge[] = [];
  const nodeColumns = tableColumns(db, 'nodes');
  const seenNodeIds = new Set<string>();
  const seenFilePaths = new Set<string>();

  const lineCol = nodeColumns.has('start_line')
    ? 'start_line'
    : nodeColumns.has('line')
      ? 'line'
      : null;

  const nodeSelect = [
    'id',
    'kind',
    'name',
    nodeColumns.has('qualified_name') ? 'qualified_name' : null,
    'file_path',
    lineCol,
    nodeColumns.has('end_line') ? 'end_line' : null,
    nodeColumns.has('language') ? 'language' : null,
    nodeColumns.has('signature') ? 'signature' : null,
  ]
    .filter(Boolean)
    .join(', ');

  const nodeRows = db.prepare(`SELECT ${nodeSelect} FROM nodes`).all() as Record<string, unknown>[];

  for (const row of nodeRows) {
    const kind = String(row.kind);
    const localId = String(row.id);

    if (kind === 'file') {
      const filePath = String(row.file_path);
      seenFilePaths.add(filePath);
      nodes.push(makeFileNode(repoId, filePath, { language: row.language ?? null }));
      continue;
    }

    seenNodeIds.add(localId);
    nodes.push(
      makeSymbolNode(repoId, localId, kind, {
        name: row.name,
        ...(row.qualified_name != null ? { qualifiedName: row.qualified_name } : {}),
        filePath: row.file_path,
        ...(lineCol && row[lineCol] != null ? { line: row[lineCol] } : {}),
        ...(row.end_line != null ? { endLine: row.end_line } : {}),
        ...(row.language != null ? { language: row.language } : {}),
        ...(row.signature != null ? { signature: row.signature } : {}),
      }),
    );
  }

  if (hasTable(db, 'files')) {
    const fileColumns = tableColumns(db, 'files');
    const pathCol = fileColumns.has('path') ? 'path' : 'file_path';
    const languageCol = fileColumns.has('language') ? 'language' : null;
    const fileSelect = [pathCol, languageCol].filter(Boolean).join(', ');
    const fileRows = db.prepare(`SELECT ${fileSelect} FROM files`).all() as Record<string, unknown>[];

    for (const row of fileRows) {
      const filePath = String(row[pathCol]);
      if (seenFilePaths.has(filePath)) {
        continue;
      }
      seenFilePaths.add(filePath);
      nodes.push(
        makeFileNode(repoId, filePath, {
          ...(languageCol && row[languageCol] != null ? { language: row[languageCol] } : {}),
        }),
      );
    }
  }

  const edgeColumns = tableColumns(db, 'edges');
  const sourceCol = pickEdgeColumn(edgeColumns, ['source_id', 'from_id', 'source']);
  const targetCol = pickEdgeColumn(edgeColumns, ['target_id', 'to_id', 'target']);
  const kindCol = edgeColumns.has('kind') ? 'kind' : null;
  const lineNumberCol = edgeColumns.has('line_number')
    ? 'line_number'
    : edgeColumns.has('line')
      ? 'line'
      : null;

  if (!sourceCol || !targetCol) {
    return { nodes, edges };
  }

  const edgeSelect = [sourceCol, targetCol, kindCol, lineNumberCol].filter(Boolean).join(', ');
  const edgeRows = db.prepare(`SELECT ${edgeSelect} FROM edges`).all() as Record<string, unknown>[];

  for (const row of edgeRows) {
    const edgeKind = kindCol ? String(row[kindCol]) : 'calls';
    if (edgeKind !== 'calls') {
      continue;
    }

    const sourceId = String(row[sourceCol]);
    const targetId = String(row[targetCol]);
    if (!seenNodeIds.has(sourceId) || !seenNodeIds.has(targetId)) {
      continue;
    }

    const src = symbolNodeId(repoId, sourceId);
    const dst = symbolNodeId(repoId, targetId);
    const evidence =
      lineNumberCol && row[lineNumberCol] != null
        ? [`${String(row[lineNumberCol])}`]
        : [];

    const sourceNode = nodeRows.find((node) => String(node.id) === sourceId);
    if (sourceNode && lineNumberCol && row[lineNumberCol] != null) {
      evidence[0] = `${String(sourceNode.file_path)}:${String(row[lineNumberCol])}`;
    }

    edges.push(makeCallEdge(repoId, src, dst, evidence));
  }

  return { nodes, edges };
}

export function projectCodegraph(repoId: string, dbPath: string): ExtractResult {
  let db: Database.Database | undefined;
  try {
    db = new Database(dbPath, { readonly: true, fileMustExist: true });
    const schema = detectSchema(db);
    if (!schema) {
      return {
        nodes: [],
        edges: [],
        errors: [{ file: dbPath, message: 'Unsupported CodeGraph schema: expected nodes or symbols table' }],
      };
    }

    const projected =
      schema === 'nodes-edges'
        ? projectNodesEdgesSchema(db, repoId)
        : projectSymbolsCallsSchema(db, repoId);

    return {
      nodes: projected.nodes,
      edges: projected.edges,
      errors: [],
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      nodes: [],
      edges: [],
      errors: [{ file: dbPath, message }],
    };
  } finally {
    db?.close();
  }
}
