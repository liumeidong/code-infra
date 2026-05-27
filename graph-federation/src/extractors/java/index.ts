import fs from 'fs/promises';
import path from 'path';
import { normalizePath } from '../../linker/normalize-path.js';
import type { FederationEdge } from '../../types/edge.js';
import type { FederationNode } from '../../types/node.js';
import type { ExtractResult, ExtractorPlugin, RepoProfile } from '../types.js';

const REQUEST_MAPPING_RE =
  /@RequestMapping\s*\(\s*(?:(?:value|path)\s*=\s*)?["']([^"']+)["']/i;
const MAPPING_DECORATOR_RE =
  /@(Get|Post|Put|Delete|Patch)Mapping\s*(?:\(\s*["']([^"']*)["']\s*\))?/gi;
const FEIGN_CLIENT_RE = /@FeignClient\s*\([^)]*name\s*=\s*["']([^"']+)["']/i;
const METHOD_DEF_RE =
  /^\s*(?:(?:public|private|protected)\s+)?[\w.<>,\s\[\]?]+\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/;

const SKIP_DIRS = new Set(['target', 'build', 'out', 'node_modules', '.git']);

function isEnabled(profile: RepoProfile, pluginId: string): boolean {
  const enabled = profile.extractors?.enabled;
  if (!enabled || enabled.length === 0) {
    return true;
  }
  return enabled.includes(pluginId);
}

async function walkJavaFiles(rootPath: string): Promise<string[]> {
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
      } else if (entry.isFile() && entry.name.endsWith('.java')) {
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

function combineRoutePath(classPrefix: string, methodPath: string): string {
  const segments = [classPrefix, methodPath]
    .filter((segment) => segment.length > 0)
    .map((segment) => segment.replace(/^\/+|\/+$/g, ''));
  if (segments.length === 0) {
    return '/';
  }
  return `/${segments.join('/')}`;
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
  targetService?: string,
): FederationNode {
  const normalized = normalizePath(rawPath);
  const props: Record<string, unknown> = {
    method: method.toUpperCase(),
    path: normalized,
    rawPath,
    file,
    line,
  };
  if (targetService) {
    props.targetService = targetService;
  }
  return {
    id: clientNodeId(repoId, method, normalized),
    type: 'http_client',
    repoId,
    layer: 'L2',
    props,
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
    source: 'static-java',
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
  let classPrefix = '';
  let feignTargetService: string | undefined;

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const line = lines[lineIndex];
    const lineNo = lineIndex + 1;

    const requestMappingMatch = REQUEST_MAPPING_RE.exec(line);
    if (requestMappingMatch) {
      classPrefix = requestMappingMatch[1];
    }

    const feignMatch = FEIGN_CLIENT_RE.exec(line);
    if (feignMatch) {
      feignTargetService = feignMatch[1];
    }

    MAPPING_DECORATOR_RE.lastIndex = 0;
    let mappingMatch: RegExpExecArray | null;
    while ((mappingMatch = MAPPING_DECORATOR_RE.exec(line)) !== null) {
      const method = mappingMatch[1];
      const methodPath = mappingMatch[2] ?? '';
      const rawPath = combineRoutePath(classPrefix, methodPath);

      if (feignTargetService) {
        const clientNode = makeClientNode(
          repoId,
          method,
          rawPath,
          file,
          lineNo,
          feignTargetService,
        );
        if (!seenNodeIds.has(clientNode.id)) {
          seenNodeIds.add(clientNode.id);
          nodes.push(clientNode);
        }
      } else {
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
    }
  }

  return { nodes, edges };
}

export const javaSpringExtractor: ExtractorPlugin = {
  id: 'java-spring',
  languages: ['java'],
  async extract(repoId: string, rootPath: string, profile: RepoProfile): Promise<ExtractResult> {
    if (!isEnabled(profile, 'java-spring')) {
      return { nodes: [], edges: [], errors: [] };
    }

    const nodes: FederationNode[] = [];
    const edges: FederationEdge[] = [];
    const errors: ExtractResult['errors'] = [];

    const files = await walkJavaFiles(rootPath);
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
