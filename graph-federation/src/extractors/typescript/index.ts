import fs from 'fs/promises';
import path from 'path';
import { normalizePath } from '../../linker/normalize-path.js';
import type { FederationEdge } from '../../types/edge.js';
import type { FederationNode } from '../../types/node.js';
import type { ExtractResult, ExtractorPlugin, RepoProfile } from '../types.js';

const CONTROLLER_RE = /@Controller\s*\(\s*['"]([^'"]*)['"]\s*\)/i;
const ROUTE_DECORATOR_RE =
  /@(Get|Post|Put|Delete|Patch)\s*(?:\(\s*(?:['"]([^'"]*)['"]\s*)?\))?/gi;
const AXIOS_LITERAL_RE =
  /axios\.(get|post|put|delete|patch)\s*\(\s*['"]([^'"]+)['"]/gi;
const AXIOS_TEMPLATE_RE =
  /axios\.(get|post|put|delete|patch)\s*\(\s*`([^`]+)`/gi;
const FETCH_LITERAL_RE = /fetch\s*\(\s*['"]([^'"]+)['"]/gi;
const METHOD_DEF_RE = /^\s*(?:async\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*\(/;

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'coverage']);
const TS_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx']);

function isEnabled(profile: RepoProfile, pluginId: string): boolean {
  const enabled = profile.extractors?.enabled;
  if (!enabled || enabled.length === 0) {
    return true;
  }
  return enabled.includes(pluginId);
}

async function walkTsFiles(rootPath: string): Promise<string[]> {
  const files: string[] = [];

  async function walk(dir: string): Promise<void> {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) {
          continue;
        }
        await walk(fullPath);
      } else if (entry.isFile() && TS_EXTENSIONS.has(path.extname(entry.name))) {
        files.push(fullPath);
      }
    }
  }

  await walk(rootPath);
  return files;
}

function relPath(rootPath: string, filePath: string): string {
  return path.relative(rootPath, filePath).split(path.sep).join('/');
}

function routeNodeId(repoId: string, method: string, normalizedPath: string): string {
  return `${repoId}::route:${method.toUpperCase()}:${normalizedPath}`;
}

function clientNodeId(repoId: string, method: string, normalizedPath: string): string {
  return `${repoId}::client:${method.toUpperCase()}:${normalizedPath}`;
}

function symbolNodeId(repoId: string, file: string, name: string): string {
  return `${repoId}::symbol:${file}:${name}`;
}

function combineRoutePath(controllerPrefix: string, methodPath: string): string {
  const segments = [controllerPrefix, methodPath]
    .filter((segment) => segment.length > 0)
    .map((segment) => segment.replace(/^\/+|\/+$/g, ''));
  if (segments.length === 0) {
    return '/';
  }
  return `/${segments.join('/')}`;
}

function resolveTemplateLiteral(template: string): string {
  let resolved = template.replace(/^\$\{[A-Za-z_][A-Za-z0-9_]*\}/, '');
  resolved = resolved.replace(/\$\{[^}]+\}/g, ':id');
  resolved = resolved.replace(/\/{2,}/g, '/');
  return normalizePath(resolved);
}

function normalizeClientPath(rawPath: string, fromTemplate: boolean): string {
  return fromTemplate ? resolveTemplateLiteral(rawPath) : normalizePath(rawPath);
}

function findHandlerName(lines: string[], decoratorLineIndex: number): string | undefined {
  for (let i = decoratorLineIndex + 1; i < Math.min(lines.length, decoratorLineIndex + 6); i++) {
    const match = METHOD_DEF_RE.exec(lines[i]);
    if (match) {
      return match[1];
    }
  }
  return undefined;
}

function makeRouteNode(
  repoId: string,
  method: string,
  rawPath: string,
  file: string,
  line: number,
): FederationNode {
  const normalized = normalizePath(rawPath);
  return {
    id: routeNodeId(repoId, method, normalized),
    type: 'http_route',
    repoId,
    layer: 'L2',
    props: {
      method: method.toUpperCase(),
      path: normalized,
      rawPath,
      file,
      line,
    },
  };
}

function makeClientNode(
  repoId: string,
  method: string,
  rawPath: string,
  file: string,
  line: number,
  fromTemplate = false,
): FederationNode {
  const normalized = normalizeClientPath(rawPath, fromTemplate);
  return {
    id: clientNodeId(repoId, method, normalized),
    type: 'http_client',
    repoId,
    layer: 'L2',
    props: {
      method: method.toUpperCase(),
      path: normalized,
      rawPath,
      file,
      line,
    },
  };
}

function makeDefinesRouteEdge(
  repoId: string,
  symbolId: string,
  routeId: string,
  evidence: string,
): FederationEdge {
  return {
    id: `${repoId}::defines_route:${symbolId}->${routeId}`,
    type: 'defines_route',
    src: symbolId,
    dst: routeId,
    confidence: 'extracted',
    source: 'static-typescript',
    evidence: [evidence],
    score: 0.85,
    repoId,
  };
}

function extractFromFile(
  repoId: string,
  rootPath: string,
  filePath: string,
  content: string,
): Pick<ExtractResult, 'nodes' | 'edges'> {
  const nodes: FederationNode[] = [];
  const edges: FederationEdge[] = [];
  const seenNodeIds = new Set<string>();
  const file = relPath(rootPath, filePath);
  const lines = content.split(/\r?\n/);
  let controllerPrefix = '';

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const line = lines[lineIndex];
    const lineNo = lineIndex + 1;

    const controllerMatch = CONTROLLER_RE.exec(line);
    if (controllerMatch) {
      controllerPrefix = controllerMatch[1];
    }

    ROUTE_DECORATOR_RE.lastIndex = 0;
    let routeMatch: RegExpExecArray | null;
    while ((routeMatch = ROUTE_DECORATOR_RE.exec(line)) !== null) {
      const method = routeMatch[1];
      const methodPath = routeMatch[2] ?? '';
      const rawPath = combineRoutePath(controllerPrefix, methodPath);
      const routeNode = makeRouteNode(repoId, method, rawPath, file, lineNo);
      if (!seenNodeIds.has(routeNode.id)) {
        seenNodeIds.add(routeNode.id);
        nodes.push(routeNode);
      }

      const handlerName = findHandlerName(lines, lineIndex);
      if (handlerName) {
        const symbolId = symbolNodeId(repoId, file, handlerName);
        edges.push(
          makeDefinesRouteEdge(repoId, symbolId, routeNode.id, `${file}:${lineNo}`),
        );
      }
    }

    const clientMatches: Array<{ method: string; rawPath: string; fromTemplate: boolean }> =
      [];

    AXIOS_TEMPLATE_RE.lastIndex = 0;
    let templateMatch: RegExpExecArray | null;
    while ((templateMatch = AXIOS_TEMPLATE_RE.exec(line)) !== null) {
      clientMatches.push({
        method: templateMatch[1],
        rawPath: templateMatch[2],
        fromTemplate: true,
      });
    }

    AXIOS_LITERAL_RE.lastIndex = 0;
    let axiosLiteralMatch: RegExpExecArray | null;
    while ((axiosLiteralMatch = AXIOS_LITERAL_RE.exec(line)) !== null) {
      clientMatches.push({
        method: axiosLiteralMatch[1],
        rawPath: axiosLiteralMatch[2],
        fromTemplate: false,
      });
    }

    FETCH_LITERAL_RE.lastIndex = 0;
    let fetchMatch: RegExpExecArray | null;
    while ((fetchMatch = FETCH_LITERAL_RE.exec(line)) !== null) {
      clientMatches.push({
        method: 'get',
        rawPath: fetchMatch[1],
        fromTemplate: false,
      });
    }

    for (const { method, rawPath, fromTemplate } of clientMatches) {
      const clientNode = makeClientNode(
        repoId,
        method,
        rawPath,
        file,
        lineNo,
        fromTemplate,
      );
      if (!seenNodeIds.has(clientNode.id)) {
        seenNodeIds.add(clientNode.id);
        nodes.push(clientNode);
      }
    }
  }

  return { nodes, edges };
}

export const typescriptNestExtractor: ExtractorPlugin = {
  id: 'typescript-nest',
  languages: ['typescript', 'javascript'],
  async extract(repoId: string, rootPath: string, profile: RepoProfile): Promise<ExtractResult> {
    if (!isEnabled(profile, 'typescript-nest')) {
      return { nodes: [], edges: [], errors: [] };
    }

    const nodes: FederationNode[] = [];
    const edges: FederationEdge[] = [];
    const errors: ExtractResult['errors'] = [];

    const files = await walkTsFiles(rootPath);
    for (const filePath of files) {
      try {
        const content = await fs.readFile(filePath, 'utf-8');
        const extracted = extractFromFile(repoId, rootPath, filePath, content);
        nodes.push(...extracted.nodes);
        edges.push(...extracted.edges);
      } catch (err) {
        errors.push({
          file: relPath(rootPath, filePath),
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }

    return { nodes, edges, errors };
  },
};
