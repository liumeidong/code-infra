import { spawn } from 'child_process';
import fs from 'fs/promises';
import path from 'path';
import type { ExtractResult } from '../extractors/types.js';
import type { FederationEdge } from '../types/edge.js';
import type { FederationNode } from '../types/node.js';

const GRAPHIFY_LOG = 'graphify deep not configured';

export interface GraphifyRunnerOptions {
  repoId: string;
  rootPath: string;
  federationRoot: string;
  log?: (message: string) => void;
}

interface GraphifyGraphJson {
  nodes?: Array<{ id?: string; type?: string; label?: string; props?: Record<string, unknown> }>;
  edges?: Array<{
    id?: string;
    type?: string;
    source?: string;
    target?: string;
    src?: string;
    dst?: string;
  }>;
}

function defaultLog(message: string): void {
  console.log(message);
}

function emptyResult(): ExtractResult {
  return { nodes: [], edges: [], errors: [] };
}

function graphifyCachePath(federationRoot: string, repoId: string): string {
  return path.join(federationRoot, 'l3-cache', repoId, 'l3-graph.json');
}

function graphJsonPath(docsPath: string): string {
  return path.join(docsPath, 'graph.json');
}

function convertGraphifyJson(
  repoId: string,
  graph: GraphifyGraphJson,
): Pick<ExtractResult, 'nodes' | 'edges'> {
  const nodes: FederationNode[] = [];
  const edges: FederationEdge[] = [];

  for (const node of graph.nodes ?? []) {
    if (!node.id || !node.type) {
      continue;
    }
    nodes.push({
      id: `${repoId}::graphify:${node.id}`,
      type: node.type,
      repoId,
      layer: 'L3',
      props: {
        label: node.label,
        ...(node.props ?? {}),
        source: 'graphify',
      },
    });
  }

  for (const edge of graph.edges ?? []) {
    const src = edge.src ?? edge.source;
    const dst = edge.dst ?? edge.target;
    if (!src || !dst || !edge.type) {
      continue;
    }
    edges.push({
      id: `${repoId}::graphify:${edge.id ?? `${src}->${dst}`}`,
      type: edge.type,
      src: `${repoId}::graphify:${src}`,
      dst: `${repoId}::graphify:${dst}`,
      confidence: 'inferred',
      source: 'graphify',
      evidence: [],
      score: 0.6,
      repoId,
    });
  }

  return { nodes, edges };
}

async function runGraphifyCommand(
  pythonPath: string,
  docsPath: string,
): Promise<{ ok: boolean; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(
      pythonPath,
      ['-m', 'graphify', docsPath, '--no-viz', '--update'],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );

    let stderr = '';
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });

    child.on('error', (err) => {
      resolve({ ok: false, stderr: err.message });
    });

    child.on('close', (code) => {
      resolve({ ok: code === 0, stderr });
    });
  });
}

export async function runGraphifyDeep(options: GraphifyRunnerOptions): Promise<ExtractResult> {
  const log = options.log ?? defaultLog;
  const pythonPath = process.env.GRAPHIFY_PYTHON;

  if (!pythonPath) {
    log(GRAPHIFY_LOG);
    return emptyResult();
  }

  const docsPath = path.join(options.rootPath, 'docs');
  try {
    await fs.access(docsPath);
  } catch {
    return emptyResult();
  }

  const run = await runGraphifyCommand(pythonPath, docsPath);
  if (!run.ok) {
    return {
      nodes: [],
      edges: [],
      errors: [{ file: docsPath, message: run.stderr || 'graphify command failed' }],
    };
  }

  const graphPath = graphJsonPath(docsPath);
  let raw: string;
  try {
    raw = await fs.readFile(graphPath, 'utf-8');
  } catch (err) {
    return {
      nodes: [],
      edges: [],
      errors: [
        {
          file: graphPath,
          message: err instanceof Error ? err.message : String(err),
        },
      ],
    };
  }

  const graph = JSON.parse(raw) as GraphifyGraphJson;
  const converted = convertGraphifyJson(options.repoId, graph);
  const cachePath = graphifyCachePath(options.federationRoot, options.repoId);
  await fs.mkdir(path.dirname(cachePath), { recursive: true });
  await fs.writeFile(
    cachePath,
    JSON.stringify({ nodes: converted.nodes, edges: converted.edges }, null, 2),
    'utf-8',
  );

  return {
    nodes: converted.nodes,
    edges: converted.edges,
    errors: [],
  };
}

export { GRAPHIFY_LOG };
