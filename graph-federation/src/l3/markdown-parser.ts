import fs from 'fs/promises';
import path from 'path';
import { normalizePath } from '../linker/normalize-path.js';
import type { Confidence } from '../types/edge.js';
import type { FederationEdge } from '../types/edge.js';
import type { FederationNode } from '../types/node.js';
import type { ExtractResult } from '../extractors/types.js';

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'target', 'venv', '.venv']);

const SERVICE_RE = /\*\*([\w-]+-service)\*\*|(?<![\w./:])([\w-]+-service)(?![\w-])/gi;
const HTTP_RE = /\b(GET|POST|PUT|DELETE|PATCH)\s+(\/api[^\s`"'>,]+)/gi;
const KAFKA_COLON_RE = /Kafka:\s*[`"']?([\w.-]+)[`"']?/gi;
const KAFKA_TOPIC_RE = /[`"']([\w.-]+)[`"']\s+Kafka\s+topic/gi;
const HEADING_RE = /^#\s+(.+?)\s*$/m;

export interface MarkdownReference {
  kind: 'service' | 'http_route' | 'kafka_topic';
  value: string;
  method?: string;
  line: number;
}

function relPath(rootPath: string, filePath: string): string {
  return path.relative(rootPath, filePath).split(path.sep).join('/');
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function docNodeId(repoId: string, file: string): string {
  return `${repoId}::doc:${file}`;
}

function conceptNodeId(repoId: string, slug: string): string {
  return `${repoId}::concept:${slug}`;
}

function serviceNodeId(serviceName: string): string {
  return `${serviceName}::svc:${serviceName}`;
}

function routeNodeId(repoId: string, method: string, routePath: string): string {
  return `${repoId}::route:${method.toUpperCase()}:${normalizePath(routePath)}`;
}

function mqPublisherNodeId(repoId: string, topic: string): string {
  return `${repoId}::mq:publish:${topic}`;
}

async function walkMarkdownFiles(rootPath: string): Promise<string[]> {
  const docsRoot = path.join(rootPath, 'docs');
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
      } else if (entry.isFile() && entry.name.endsWith('.md')) {
        files.push(fullPath);
      }
    }
  }

  await walk(docsRoot);
  return files;
}

function lineNumberAt(content: string, index: number): number {
  return content.slice(0, index).split(/\r?\n/).length;
}

function uniqueBy<T>(items: T[], keyFn: (item: T) => string): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    const key = keyFn(item);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    out.push(item);
  }
  return out;
}

export function extractMarkdownReferences(content: string): MarkdownReference[] {
  const refs: MarkdownReference[] = [];

  for (const match of content.matchAll(SERVICE_RE)) {
    const service = match[1] ?? match[2];
    if (!service) {
      continue;
    }
    refs.push({
      kind: 'service',
      value: service,
      line: lineNumberAt(content, match.index ?? 0),
    });
  }

  for (const match of content.matchAll(HTTP_RE)) {
    refs.push({
      kind: 'http_route',
      value: match[2],
      method: match[1].toUpperCase(),
      line: lineNumberAt(content, match.index ?? 0),
    });
  }

  for (const match of content.matchAll(KAFKA_COLON_RE)) {
    refs.push({
      kind: 'kafka_topic',
      value: match[1],
      line: lineNumberAt(content, match.index ?? 0),
    });
  }

  for (const match of content.matchAll(KAFKA_TOPIC_RE)) {
    refs.push({
      kind: 'kafka_topic',
      value: match[1],
      line: lineNumberAt(content, match.index ?? 0),
    });
  }

  return uniqueBy(refs, (ref) => `${ref.kind}:${ref.method ?? ''}:${ref.value}`);
}

function extractConceptTitle(content: string): string | undefined {
  const match = HEADING_RE.exec(content);
  return match?.[1]?.trim();
}

function makeEdge(
  repoId: string,
  type: 'documents' | 'implements',
  src: string,
  dst: string,
  confidence: Confidence,
  evidence: string,
  score: number,
): FederationEdge {
  return {
    id: `${repoId}::l3:${type}:${src}->${dst}`,
    type,
    src,
    dst,
    confidence,
    source: 'l3-markdown',
    evidence: [evidence],
    score,
    repoId,
  };
}

function resolveImplementsTarget(
  repoId: string,
  ref: MarkdownReference,
): { dst: string; evidence: string } | undefined {
  const evidence = `${ref.kind}:${ref.value}:${ref.line}`;

  if (ref.kind === 'service') {
    return { dst: serviceNodeId(ref.value), evidence };
  }

  if (ref.kind === 'http_route' && ref.method) {
    return {
      dst: routeNodeId(repoId, ref.method, ref.value),
      evidence,
    };
  }

  if (ref.kind === 'kafka_topic') {
    return {
      dst: mqPublisherNodeId(repoId, ref.value),
      evidence,
    };
  }

  return undefined;
}

export function parseMarkdownFile(
  repoId: string,
  rootPath: string,
  filePath: string,
  content: string,
): Pick<ExtractResult, 'nodes' | 'edges'> {
  const file = relPath(rootPath, filePath);
  const docId = docNodeId(repoId, file);
  const nodes: FederationNode[] = [
    {
      id: docId,
      type: 'doc',
      repoId,
      layer: 'L3',
      props: {
        file,
        title: extractConceptTitle(content),
      },
    },
  ];
  const edges: FederationEdge[] = [];

  const conceptTitle = extractConceptTitle(content);
  if (conceptTitle) {
    const slug = slugify(conceptTitle);
    const conceptId = conceptNodeId(repoId, slug);
    nodes.push({
      id: conceptId,
      type: 'concept',
      repoId,
      layer: 'L3',
      props: {
        title: conceptTitle,
        slug,
        file,
      },
    });
    edges.push(
      makeEdge(repoId, 'documents', docId, conceptId, 'extracted', `${file}#heading`, 0.85),
    );
  }

  for (const ref of extractMarkdownReferences(content)) {
    const target = resolveImplementsTarget(repoId, ref);
    if (!target) {
      continue;
    }
    edges.push(
      makeEdge(
        repoId,
        'implements',
        docId,
        target.dst,
        'inferred',
        `${file}:${target.evidence}`,
        0.65,
      ),
    );
  }

  return { nodes, edges };
}

export async function parseRepoMarkdownDocs(
  repoId: string,
  rootPath: string,
): Promise<ExtractResult> {
  const nodes: FederationNode[] = [];
  const edges: FederationEdge[] = [];
  const errors: ExtractResult['errors'] = [];
  const seenNodeIds = new Set<string>();
  const seenEdgeIds = new Set<string>();

  const files = await walkMarkdownFiles(rootPath);
  for (const filePath of files) {
    try {
      const content = await fs.readFile(filePath, 'utf-8');
      const parsed = parseMarkdownFile(repoId, rootPath, filePath, content);
      for (const node of parsed.nodes) {
        if (!seenNodeIds.has(node.id)) {
          seenNodeIds.add(node.id);
          nodes.push(node);
        }
      }
      for (const edge of parsed.edges) {
        if (!seenEdgeIds.has(edge.id)) {
          seenEdgeIds.add(edge.id);
          edges.push(edge);
        }
      }
    } catch (err) {
      errors.push({
        file: relPath(rootPath, filePath),
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return { nodes, edges, errors };
}
