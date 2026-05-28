import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, type TopologyResponse } from '../api/client';
import { GraphCanvas } from '../components/GraphCanvas';
import { queryErrorMessage } from '../utils/queryError';

function findEdgeById(graph: TopologyResponse | undefined, edgeId?: string) {
  if (!graph || !edgeId) return undefined;
  return graph.edges.find((edge) => edge.id === edgeId);
}

function findNodeById(graph: TopologyResponse | undefined, nodeId?: string) {
  if (!graph || !nodeId) return undefined;
  return graph.nodes.find((node) => node.id === nodeId);
}

export function GraphPage(): JSX.Element {
  const [selectedNodeId, setSelectedNodeId] = useState<string>();
  const [selectedEdgeId, setSelectedEdgeId] = useState<string>();
  const [impactSymbolId, setImpactSymbolId] = useState('');
  const [pathFrom, setPathFrom] = useState('');
  const [pathTo, setPathTo] = useState('');
  const [highlightedNodeIds, setHighlightedNodeIds] = useState<string[]>([]);
  const [highlightedEdgeIds, setHighlightedEdgeIds] = useState<string[]>([]);
  const [drillRepoId, setDrillRepoId] = useState<string>();

  const topologyQuery = useQuery({
    queryKey: ['topology', drillRepoId ?? 'all'],
    queryFn: () => (drillRepoId ? api.getRepoSubgraph(drillRepoId) : api.getTopology()),
  });

  const edgeDetailQuery = useQuery({
    queryKey: ['edge', selectedEdgeId],
    queryFn: () => api.getEdge(selectedEdgeId!),
    enabled: Boolean(selectedEdgeId),
  });

  const graph = topologyQuery.data;
  const selectedNode = findNodeById(graph, selectedNodeId);
  const selectedEdge = findEdgeById(graph, selectedEdgeId);

  const repoIds = useMemo(() => {
    const all = (graph?.nodes ?? []).map((node) => node.repoId).filter((item): item is string => Boolean(item));
    return [...new Set(all)].sort();
  }, [graph?.nodes]);

  async function runImpact(): Promise<void> {
    if (!impactSymbolId.trim()) return;
    const result = await api.queryImpact(impactSymbolId.trim());
    setHighlightedNodeIds(result.affected.services);
    setHighlightedEdgeIds(result.ambiguous.map((item) => item.edgeId));
  }

  async function runPath(): Promise<void> {
    if (!pathFrom.trim() || !pathTo.trim()) return;
    const result = await api.queryPath(pathFrom.trim(), pathTo.trim());
    setHighlightedNodeIds(result.path);
    setHighlightedEdgeIds(result.edges);
  }

  return (
    <section className="stack">
      <div className="panel panel-header">
        <h2>{drillRepoId ? `Repo Subgraph: ${drillRepoId}` : 'Federation Topology'}</h2>
        {drillRepoId ? (
          <button
            type="button"
            onClick={() => {
              setDrillRepoId(undefined);
              setHighlightedEdgeIds([]);
              setHighlightedNodeIds([]);
            }}
          >
            Back to full graph
          </button>
        ) : null}
      </div>

      <div className="graph-layout">
        <div className="panel query-panel">
          <h3>Queries</h3>
          <label>
            <span>Impact symbol_id</span>
            <input value={impactSymbolId} onChange={(e) => setImpactSymbolId(e.target.value)} />
          </label>
          <button type="button" onClick={runImpact}>
            Run Impact
          </button>
          <label>
            <span>Path from service</span>
            <input value={pathFrom} onChange={(e) => setPathFrom(e.target.value)} />
          </label>
          <label>
            <span>Path to service</span>
            <input value={pathTo} onChange={(e) => setPathTo(e.target.value)} />
          </label>
          <button type="button" onClick={runPath}>
            Run Path
          </button>
          {!drillRepoId ? (
            <>
              <h4>Repo Drill-down</h4>
              <select onChange={(e) => setDrillRepoId(e.target.value || undefined)} defaultValue="">
                <option value="">Select repo</option>
                {repoIds.map((repoId) => (
                  <option key={repoId} value={repoId}>
                    {repoId}
                  </option>
                ))}
              </select>
            </>
          ) : null}
        </div>

        <div className="panel graph-panel">
          {topologyQuery.isLoading ? (
            <div>Loading graph...</div>
          ) : topologyQuery.error || !graph ? (
            <div className="error">
              <div>Failed to load graph data.</div>
              {topologyQuery.error ? (
                <pre className="code-box">{queryErrorMessage(topologyQuery.error)}</pre>
              ) : null}
              <p className="hint">
                确认 server 已启动且 API 可访问。若提示 NODE_MODULE_VERSION，请在 graph-federation 目录执行{' '}
                <code>npm rebuild better-sqlite3</code> 并用同一 Node 版本运行 serve。
              </p>
            </div>
          ) : (
            <GraphCanvas
              graph={graph}
              selectedNodeId={selectedNodeId}
              selectedEdgeId={selectedEdgeId}
              highlightedNodeIds={highlightedNodeIds}
              highlightedEdgeIds={highlightedEdgeIds}
              onNodeSelect={(nodeId) => {
                setSelectedNodeId(nodeId);
                setSelectedEdgeId(undefined);
              }}
              onEdgeSelect={(edgeId) => {
                setSelectedEdgeId(edgeId);
                setSelectedNodeId(undefined);
              }}
            />
          )}
        </div>

        <div className="panel side-panel">
          <h3>Details</h3>
          {selectedNode ? (
            <div className="stack-xs">
              <div>
                <strong>Node</strong>: {selectedNode.id}
              </div>
              <div>
                <strong>Type</strong>: {selectedNode.type}
              </div>
              <div>
                <strong>Repo</strong>: {selectedNode.repoId ?? '-'}
              </div>
            </div>
          ) : null}
          {selectedEdge ? (
            <div className="stack-xs">
              <div>
                <strong>Edge</strong>: {selectedEdge.id}
              </div>
              <div>
                <strong>Type</strong>: {selectedEdge.type}
              </div>
              <div>
                <strong>Score</strong>: {selectedEdge.score}
              </div>
              <div>
                <strong>Confidence</strong>: {selectedEdge.confidence}
              </div>
              {edgeDetailQuery.data?.found ? (
                <pre className="code-box">{JSON.stringify(edgeDetailQuery.data.edge, null, 2)}</pre>
              ) : null}
            </div>
          ) : null}
          {!selectedNode && !selectedEdge ? <div>Click a node or edge to inspect details.</div> : null}
        </div>
      </div>
    </section>
  );
}
