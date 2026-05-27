import fs from 'fs/promises';
import path from 'path';
import { openFederationDb } from '../db/store.js';
import type { ExtractResult } from '../extractors/types.js';
import { linkGrpc } from '../linker/grpc-linker.js';
import type { GrpcMethod } from '../linker/grpc-linker.js';
import { linkHttp } from '../linker/http-linker.js';
import type { HttpClient, HttpRoute } from '../linker/http-linker.js';
import { linkMq } from '../linker/mq-linker.js';
import type { MqPublisher, MqSubscriber } from '../linker/mq-linker.js';
import type { FederationEdge } from '../types/edge.js';
import type { FederationNode } from '../types/node.js';

export interface MergeOptions {
  federationRoot: string;
  dbPath: string;
  envMap: Record<string, string>;
}

export interface MergeResult {
  nodesUpserted: number;
  stagingEdgesUpserted: number;
  linkerEdgesUpserted: number;
  httpEdges: number;
  mqEdges: number;
  grpcEdges: number;
}

export function mergeExtractResults(...parts: ExtractResult[]): ExtractResult {
  const nodes: FederationNode[] = [];
  const edges: FederationEdge[] = [];
  const errors: ExtractResult['errors'] = [];
  const seenNodeIds = new Set<string>();

  for (const part of parts) {
    for (const node of part.nodes) {
      if (!seenNodeIds.has(node.id)) {
        seenNodeIds.add(node.id);
        nodes.push(node);
      }
    }
    edges.push(...part.edges);
    errors.push(...part.errors);
  }

  return { nodes, edges, errors };
}

export function dedupeEdges(edges: FederationEdge[]): FederationEdge[] {
  const byId = new Map<string, FederationEdge>();
  for (const edge of edges) {
    byId.set(edge.id, edge);
  }
  return [...byId.values()];
}

export function collectHttpRoutes(nodes: FederationNode[]): HttpRoute[] {
  return nodes
    .filter((node) => node.type === 'http_route')
    .map((node) => ({
      repoId: node.repoId ?? '',
      method: String(node.props.method ?? 'GET'),
      path: String(node.props.path ?? ''),
      nodeId: node.id,
    }));
}

export function collectHttpClients(nodes: FederationNode[]): HttpClient[] {
  return nodes
    .filter((node) => node.type === 'http_client')
    .map((node) => ({
      repoId: node.repoId ?? '',
      method: String(node.props.method ?? 'GET'),
      path: String(node.props.path ?? ''),
      nodeId: node.id,
      targetService:
        node.props.targetService !== undefined ? String(node.props.targetService) : undefined,
    }));
}

export function collectMqPublishers(nodes: FederationNode[]): MqPublisher[] {
  return nodes
    .filter((node) => node.type === 'mq_publisher')
    .map((node) => ({
      repoId: node.repoId ?? '',
      topic: String(node.props.topic ?? ''),
      nodeId: node.id,
    }));
}

export function collectMqSubscribers(nodes: FederationNode[]): MqSubscriber[] {
  return nodes
    .filter((node) => node.type === 'mq_subscriber')
    .map((node) => ({
      repoId: node.repoId ?? '',
      topic: String(node.props.topic ?? ''),
      nodeId: node.id,
    }));
}

export function collectGrpcClients(nodes: FederationNode[]): GrpcMethod[] {
  return nodes
    .filter((node) => node.type === 'grpc_client')
    .map((node) => ({
      repoId: node.repoId ?? '',
      service: String(node.props.service ?? ''),
      method: String(node.props.method ?? ''),
      nodeId: node.id,
    }));
}

export function collectGrpcServers(nodes: FederationNode[]): GrpcMethod[] {
  return nodes
    .filter((node) => node.type === 'grpc_server')
    .map((node) => ({
      repoId: node.repoId ?? '',
      service: String(node.props.service ?? ''),
      method: String(node.props.method ?? ''),
      nodeId: node.id,
    }));
}

export async function readStagingResults(federationRoot: string): Promise<ExtractResult[]> {
  const stagingDir = path.join(federationRoot, 'staging');
  let entries: string[];
  try {
    entries = await fs.readdir(stagingDir);
  } catch {
    return [];
  }

  const results: ExtractResult[] = [];
  for (const repoId of entries) {
    const extractedPath = path.join(stagingDir, repoId, 'extracted.json');
    try {
      const raw = await fs.readFile(extractedPath, 'utf-8');
      results.push(JSON.parse(raw) as ExtractResult);
    } catch {
      continue;
    }
  }
  return results;
}

export async function mergeStagingToDb(options: MergeOptions): Promise<MergeResult> {
  const stagingResults = await readStagingResults(options.federationRoot);
  const combined = mergeExtractResults(...stagingResults);
  const stagingEdges = dedupeEdges(combined.edges);

  const db = openFederationDb(options.dbPath);

  for (const node of combined.nodes) {
    db.upsertNode(node);
  }
  for (const edge of stagingEdges) {
    db.upsertEdge(edge);
  }

  const httpEdges = dedupeEdges(
    linkHttp(
      collectHttpClients(combined.nodes),
      collectHttpRoutes(combined.nodes),
      options.envMap,
    ),
  );
  const mqEdges = dedupeEdges(
    linkMq(collectMqPublishers(combined.nodes), collectMqSubscribers(combined.nodes)),
  );
  const grpcEdges = dedupeEdges(
    linkGrpc(collectGrpcClients(combined.nodes), collectGrpcServers(combined.nodes)),
  );
  const linkerEdges = dedupeEdges([...httpEdges, ...mqEdges, ...grpcEdges]);

  for (const edge of linkerEdges) {
    db.upsertEdge(edge);
  }

  db.close();

  return {
    nodesUpserted: combined.nodes.length,
    stagingEdgesUpserted: stagingEdges.length,
    linkerEdgesUpserted: linkerEdges.length,
    httpEdges: httpEdges.length,
    mqEdges: mqEdges.length,
    grpcEdges: grpcEdges.length,
  };
}
