import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { parse as parseYaml } from 'yaml';
import type { FederationEdge } from '../../types/edge.js';
import type { FederationNode } from '../../types/node.js';
import type { ExtractResult, ExtractorPlugin, RepoProfile } from '../types.js';

type ResourceType = 'db' | 'cache' | 'index' | 'bucket';

interface ConfigBinding {
  key: string;
  value: string;
  resourceType: ResourceType;
  file: string;
}

const ENV_FILE_RE = /^\.env(\..+)?$/;
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'target', 'venv', '.venv']);

const ENV_BINDINGS: Record<string, ResourceType> = {
  DATABASE_URL: 'db',
  REDIS_URL: 'cache',
  MONGODB_URI: 'db',
  ELASTICSEARCH_URL: 'index',
  AWS_S3_BUCKET: 'bucket',
};

function isEnabled(profile: RepoProfile, pluginId: string): boolean {
  const enabled = profile.extractors?.enabled;
  if (!enabled || enabled.length === 0) {
    return true;
  }
  return enabled.includes(pluginId);
}

function relPath(rootPath: string, filePath: string): string {
  return path.relative(rootPath, filePath).split(path.sep).join('/');
}

function serviceNodeId(repoId: string): string {
  return `${repoId}::svc:${repoId}`;
}

function hashValue(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex').slice(0, 12);
}

function resolveAlias(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    return hashValue(value);
  }

  // Simple identifiers (bucket name, host:port) — stable human-readable ids.
  if (
    !trimmed.includes('://') &&
    !trimmed.startsWith('jdbc:') &&
    !trimmed.includes('/') &&
    /^[\w.:-]+$/.test(trimmed)
  ) {
    return trimmed.replace(/[^\w.:-]/g, '_');
  }

  // Full DSN/URL values hash so distinct connections never collapse.
  return hashValue(trimmed);
}

function resourceNodeId(repoId: string, resourceType: ResourceType, value: string): string {
  return `${repoId}::${resourceType}:${resolveAlias(value)}`;
}

function defaultEdgeType(resourceType: ResourceType): 'reads' | 'writes' {
  if (resourceType === 'db' || resourceType === 'bucket') {
    return 'writes';
  }
  return 'reads';
}

async function walkConfigFiles(rootPath: string): Promise<string[]> {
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
      } else if (entry.isFile()) {
        if (ENV_FILE_RE.test(entry.name)) {
          files.push(fullPath);
        } else if (
          entry.name === 'application.yml' ||
          entry.name === 'application.yaml' ||
          entry.name === 'docker-compose.yml' ||
          entry.name === 'docker-compose.yaml'
        ) {
          files.push(fullPath);
        }
      }
    }
  }

  await walk(rootPath);
  return files;
}

function parseEnvFile(content: string, file: string): ConfigBinding[] {
  const bindings: ConfigBinding[] = [];

  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    const normalized = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : trimmed;
    const eqIndex = normalized.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }

    const key = normalized.slice(0, eqIndex).trim();
    const value = normalized.slice(eqIndex + 1).trim().replace(/^["']|["']$/g, '');
    const resourceType = ENV_BINDINGS[key];
    if (!resourceType) {
      continue;
    }

    bindings.push({ key, value, resourceType, file });
  }

  return bindings;
}

function getNestedValue(obj: unknown, keys: string[]): unknown {
  let current: unknown = obj;
  for (const key of keys) {
    if (!current || typeof current !== 'object' || !(key in current)) {
      return undefined;
    }
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

function parseApplicationYaml(content: string, file: string): ConfigBinding[] {
  const bindings: ConfigBinding[] = [];
  let doc: unknown;
  try {
    doc = parseYaml(content);
  } catch {
    return bindings;
  }

  const datasourceUrl = getNestedValue(doc, ['spring', 'datasource', 'url']);
  if (typeof datasourceUrl === 'string' && datasourceUrl.length > 0) {
    bindings.push({
      key: 'spring.datasource.url',
      value: datasourceUrl,
      resourceType: 'db',
      file,
    });
  }

  const redisHost = getNestedValue(doc, ['spring', 'redis', 'host']);
  if (typeof redisHost === 'string' && redisHost.length > 0) {
    const redisPort = getNestedValue(doc, ['spring', 'redis', 'port']);
    const value =
      typeof redisPort === 'number' || typeof redisPort === 'string'
        ? `${redisHost}:${redisPort}`
        : redisHost;
    bindings.push({
      key: 'spring.redis.host',
      value,
      resourceType: 'cache',
      file,
    });
  }

  const elasticsearchUris = getNestedValue(doc, ['spring', 'elasticsearch', 'uris']);
  if (typeof elasticsearchUris === 'string' && elasticsearchUris.length > 0) {
    bindings.push({
      key: 'spring.elasticsearch.uris',
      value: elasticsearchUris,
      resourceType: 'index',
      file,
    });
  } else if (Array.isArray(elasticsearchUris)) {
    for (const uri of elasticsearchUris) {
      if (typeof uri === 'string' && uri.length > 0) {
        bindings.push({
          key: 'spring.elasticsearch.uris',
          value: uri,
          resourceType: 'index',
          file,
        });
      }
    }
  }

  return bindings;
}

function parseDockerComposeEnvironment(
  environment: unknown,
  file: string,
): ConfigBinding[] {
  const bindings: ConfigBinding[] = [];

  if (Array.isArray(environment)) {
    for (const entry of environment) {
      if (typeof entry !== 'string') {
        continue;
      }
      const eqIndex = entry.indexOf('=');
      if (eqIndex <= 0) {
        continue;
      }
      const key = entry.slice(0, eqIndex).trim();
      const value = entry.slice(eqIndex + 1).trim();
      const resourceType = ENV_BINDINGS[key];
      if (resourceType) {
        bindings.push({ key, value, resourceType, file });
      }
    }
    return bindings;
  }

  if (environment && typeof environment === 'object') {
    for (const [key, rawValue] of Object.entries(environment)) {
      if (typeof rawValue !== 'string' && typeof rawValue !== 'number') {
        continue;
      }
      const resourceType = ENV_BINDINGS[key];
      if (resourceType) {
        bindings.push({ key, value: String(rawValue), resourceType, file });
      }
    }
  }

  return bindings;
}

function parseDockerComposeYaml(content: string, file: string): ConfigBinding[] {
  const bindings: ConfigBinding[] = [];
  let doc: unknown;
  try {
    doc = parseYaml(content);
  } catch {
    return bindings;
  }

  const services = getNestedValue(doc, ['services']);
  if (!services || typeof services !== 'object') {
    return bindings;
  }

  for (const service of Object.values(services as Record<string, unknown>)) {
    if (!service || typeof service !== 'object') {
      continue;
    }
    const environment = (service as Record<string, unknown>).environment;
    bindings.push(...parseDockerComposeEnvironment(environment, file));
  }

  return bindings;
}

function parseConfigFile(
  rootPath: string,
  filePath: string,
  content: string,
): ConfigBinding[] {
  const file = relPath(rootPath, filePath);
  const baseName = path.basename(filePath);

  if (ENV_FILE_RE.test(baseName)) {
    return parseEnvFile(content, file);
  }
  if (baseName === 'application.yml' || baseName === 'application.yaml') {
    return parseApplicationYaml(content, file);
  }
  if (baseName === 'docker-compose.yml' || baseName === 'docker-compose.yaml') {
    return parseDockerComposeYaml(content, file);
  }
  return [];
}

function makeResourceNode(
  repoId: string,
  binding: ConfigBinding,
): FederationNode {
  return {
    id: resourceNodeId(repoId, binding.resourceType, binding.value),
    type: binding.resourceType,
    repoId,
    layer: 'L0',
    props: {
      key: binding.key,
      value: binding.value,
      file: binding.file,
    },
  };
}

function makeServiceEdge(
  repoId: string,
  edgeType: 'reads' | 'writes',
  resourceId: string,
  evidence: string,
): FederationEdge {
  const svcId = serviceNodeId(repoId);
  return {
    id: `${repoId}::${edgeType}:${svcId}->${resourceId}`,
    type: edgeType,
    src: svcId,
    dst: resourceId,
    confidence: 'extracted',
    source: 'static-config',
    evidence: [evidence],
    score: 0.9,
    repoId,
  };
}

function buildGraph(
  repoId: string,
  bindings: ConfigBinding[],
): Pick<ExtractResult, 'nodes' | 'edges'> {
  const nodes: FederationNode[] = [];
  const edges: FederationEdge[] = [];
  const seenNodeIds = new Set<string>();
  const seenEdgeIds = new Set<string>();

  for (const binding of bindings) {
    const node = makeResourceNode(repoId, binding);
    if (!seenNodeIds.has(node.id)) {
      seenNodeIds.add(node.id);
      nodes.push(node);
    }

    const edgeType = defaultEdgeType(binding.resourceType);
    const edge = makeServiceEdge(
      repoId,
      edgeType,
      node.id,
      `${binding.file}:${binding.key}`,
    );
    if (!seenEdgeIds.has(edge.id)) {
      seenEdgeIds.add(edge.id);
      edges.push(edge);
    }
  }

  return { nodes, edges };
}

export const configEnvExtractor: ExtractorPlugin = {
  id: 'config-env',
  languages: ['config'],
  async extract(repoId: string, rootPath: string, profile: RepoProfile): Promise<ExtractResult> {
    if (!isEnabled(profile, 'config-env')) {
      return { nodes: [], edges: [], errors: [] };
    }

    const nodes: FederationNode[] = [];
    const edges: FederationEdge[] = [];
    const errors: ExtractResult['errors'] = [];
    const allBindings: ConfigBinding[] = [];

    const files = await walkConfigFiles(rootPath);
    for (const filePath of files) {
      try {
        const content = await fs.readFile(filePath, 'utf-8');
        allBindings.push(...parseConfigFile(rootPath, filePath, content));
      } catch (err) {
        errors.push({
          file: relPath(rootPath, filePath),
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }

    const graph = buildGraph(repoId, allBindings);
    nodes.push(...graph.nodes);
    edges.push(...graph.edges);

    return { nodes, edges, errors };
  },
};
