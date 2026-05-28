import fs from 'fs/promises';
import path from 'path';
import { normalizePath } from '../../linker/normalize-path.js';
import type { FederationEdge } from '../../types/edge.js';
import type { FederationNode } from '../../types/node.js';
import type { ExtractResult, ExtractorPlugin, RepoProfile } from '../types.js';
import {
  buildRouterPrefixIndex,
  combineRoutePath,
  type RouterPrefixIndex,
} from './router-prefix.js';

const ROUTE_DECORATOR_RE =
  /@(\w+)\.(get|post|put|delete|patch)\s*\(\s*(?:["']([^"']*)["'])?/gi;
const CLIENT_LITERAL_RE =
  /(?:httpx|requests)\.(?:get|post|put|delete|patch)\s*\(\s*["']([^"']+)["']/gi;
const CLIENT_FSTRING_RE =
  /(?:httpx|requests)\.(?:get|post|put|delete|patch)\s*\(\s*f["']([^"']+)["']/gi;
const HANDLER_DEF_RE = /^\s*(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/;
const KAFKA_PUBLISH_RE = /\.send\s*\(\s*["']([^"']+)["']/gi;
const KAFKA_LISTENER_RE = /@kafka_listener\s*\(\s*["']([^"']+)["']/gi;

const SKIP_DIRS = new Set(['venv', '.venv', '__pycache__', 'node_modules', '.git']);

function isEnabled(profile: RepoProfile, pluginId: string): boolean {
  const enabled = profile.extractors?.enabled;
  if (!enabled || enabled.length === 0) {
    return true;
  }
  return enabled.includes(pluginId);
}

async function walkPyFiles(rootPath: string): Promise<string[]> {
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
      } else if (entry.isFile() && entry.name.endsWith('.py')) {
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

function mqPublisherNodeId(repoId: string, topic: string): string {
  return `${repoId}::mq:publish:${topic}`;
}

function mqSubscriberNodeId(repoId: string, topic: string): string {
  return `${repoId}::mq:subscribe:${topic}`;
}

function symbolNodeId(repoId: string, file: string, name: string): string {
  return `${repoId}::symbol:${file}:${name}`;
}

function findHandlerName(lines: string[], decoratorLineIndex: number): string | undefined {
  for (let i = decoratorLineIndex + 1; i < Math.min(lines.length, decoratorLineIndex + 6); i++) {
    const match = HANDLER_DEF_RE.exec(lines[i]);
    if (match) {
      return match[1];
    }
  }
  return undefined;
}

function resolveFstringTemplate(template: string): string {
  let resolved = template.replace(/^\{[A-Za-z_][A-Za-z0-9_]*\}/, '');
  resolved = resolved.replace(/\/{2,}/g, '/');
  return normalizePath(resolved);
}

function normalizeClientPath(rawPath: string, fromFstring: boolean): string {
  return fromFstring ? resolveFstringTemplate(rawPath) : normalizePath(rawPath);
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
  fromFstring = false,
): FederationNode {
  const normalized = normalizeClientPath(rawPath, fromFstring);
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

function makeMqPublisherNode(
  repoId: string,
  topic: string,
  file: string,
  line: number,
): FederationNode {
  return {
    id: mqPublisherNodeId(repoId, topic),
    type: 'mq_publisher',
    repoId,
    layer: 'L2',
    props: {
      topic,
      file,
      line,
    },
  };
}

function makeMqSubscriberNode(
  repoId: string,
  topic: string,
  file: string,
  line: number,
): FederationNode {
  return {
    id: mqSubscriberNodeId(repoId, topic),
    type: 'mq_subscriber',
    repoId,
    layer: 'L2',
    props: {
      topic,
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
    source: 'static-python',
    evidence: [evidence],
    score: 0.85,
    repoId,
  };
}

function inferMethodFromLine(line: string): string {
  const match = /(?:httpx|requests)\.(get|post|put|delete|patch)/i.exec(line);
  return match?.[1] ?? 'get';
}

function extractFromFile(
  repoId: string,
  rootPath: string,
  filePath: string,
  content: string,
  prefixIndex: RouterPrefixIndex,
): Pick<ExtractResult, 'nodes' | 'edges'> {
  const nodes: FederationNode[] = [];
  const edges: FederationEdge[] = [];
  const seenNodeIds = new Set<string>();
  const file = relPath(rootPath, filePath);
  const lines = content.split(/\r?\n/);

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const line = lines[lineIndex];
    const lineNo = lineIndex + 1;

    ROUTE_DECORATOR_RE.lastIndex = 0;
    let routeMatch: RegExpExecArray | null;
    while ((routeMatch = ROUTE_DECORATOR_RE.exec(line)) !== null) {
      const routerVar = routeMatch[1];
      const method = routeMatch[2];
      const methodPath = routeMatch[3] ?? '';
      const routerPrefix = prefixIndex.resolve(file, routerVar);
      const rawPath = combineRoutePath(routerPrefix, methodPath);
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

    const clientMatches: Array<{ method: string; rawPath: string; fromFstring: boolean }> =
      [];
    CLIENT_FSTRING_RE.lastIndex = 0;
    let fMatch: RegExpExecArray | null;
    while ((fMatch = CLIENT_FSTRING_RE.exec(line)) !== null) {
      clientMatches.push({
        method: inferMethodFromLine(line),
        rawPath: fMatch[1],
        fromFstring: true,
      });
    }

    if (clientMatches.length === 0) {
      CLIENT_LITERAL_RE.lastIndex = 0;
      let literalMatch: RegExpExecArray | null;
      while ((literalMatch = CLIENT_LITERAL_RE.exec(line)) !== null) {
        clientMatches.push({
          method: inferMethodFromLine(line),
          rawPath: literalMatch[1],
          fromFstring: false,
        });
      }
    }

    for (const { method, rawPath, fromFstring } of clientMatches) {
      const clientNode = makeClientNode(
        repoId,
        method,
        rawPath,
        file,
        lineNo,
        fromFstring,
      );
      if (!seenNodeIds.has(clientNode.id)) {
        seenNodeIds.add(clientNode.id);
        nodes.push(clientNode);
      }
    }

    KAFKA_PUBLISH_RE.lastIndex = 0;
    let publishMatch: RegExpExecArray | null;
    while ((publishMatch = KAFKA_PUBLISH_RE.exec(line)) !== null) {
      const topic = publishMatch[1];
      const publisherNode = makeMqPublisherNode(repoId, topic, file, lineNo);
      if (!seenNodeIds.has(publisherNode.id)) {
        seenNodeIds.add(publisherNode.id);
        nodes.push(publisherNode);
      }
    }

    KAFKA_LISTENER_RE.lastIndex = 0;
    let listenerMatch: RegExpExecArray | null;
    while ((listenerMatch = KAFKA_LISTENER_RE.exec(line)) !== null) {
      const topic = listenerMatch[1];
      const subscriberNode = makeMqSubscriberNode(repoId, topic, file, lineNo);
      if (!seenNodeIds.has(subscriberNode.id)) {
        seenNodeIds.add(subscriberNode.id);
        nodes.push(subscriberNode);
      }
    }
  }

  return { nodes, edges };
}

export const pythonFastapiExtractor: ExtractorPlugin = {
  id: 'python-fastapi',
  languages: ['python'],
  async extract(repoId: string, rootPath: string, profile: RepoProfile): Promise<ExtractResult> {
    if (!isEnabled(profile, 'python-fastapi')) {
      return { nodes: [], edges: [], errors: [] };
    }

    const nodes: FederationNode[] = [];
    const edges: FederationEdge[] = [];
    const errors: ExtractResult['errors'] = [];

    const files = await walkPyFiles(rootPath);
    const slices: Array<{ relPath: string; content: string; absPath: string }> = [];

    for (const filePath of files) {
      try {
        const content = await fs.readFile(filePath, 'utf-8');
        slices.push({
          relPath: relPath(rootPath, filePath),
          content,
          absPath: filePath,
        });
      } catch (err) {
        errors.push({
          file: relPath(rootPath, filePath),
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }

    const prefixIndex = buildRouterPrefixIndex(
      slices.map(({ relPath, content }) => ({ relPath, content })),
    );

    for (const { relPath, content, absPath } of slices) {
      try {
        const extracted = extractFromFile(repoId, rootPath, absPath, content, prefixIndex);
        nodes.push(...extracted.nodes);
        edges.push(...extracted.edges);
      } catch (err) {
        errors.push({
          file: relPath,
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }

    return { nodes, edges, errors };
  },
};
