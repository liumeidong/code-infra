import { useEffect, useMemo, useRef } from 'react';
import cytoscape from 'cytoscape';
import type { TopologyResponse } from '../api/client';

interface GraphCanvasProps {
  graph: TopologyResponse;
  selectedNodeId?: string;
  selectedEdgeId?: string;
  highlightedNodeIds?: string[];
  highlightedEdgeIds?: string[];
  onNodeSelect: (nodeId: string) => void;
  onEdgeSelect: (edgeId: string) => void;
}

function nodeColorByType(type: string): string {
  if (type === 'service') return '#7cc6ff';
  if (type.includes('http')) return '#ffbd66';
  if (type.includes('mq') || type.includes('grpc')) return '#a7f0ba';
  if (type === 'db' || type === 'cache') return '#f78fb3';
  return '#c6c8d1';
}

export function GraphCanvas({
  graph,
  selectedNodeId,
  selectedEdgeId,
  highlightedNodeIds = [],
  highlightedEdgeIds = [],
  onNodeSelect,
  onEdgeSelect,
}: GraphCanvasProps): JSX.Element {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const cyRef = useRef<cytoscape.Core | null>(null);

  const elements = useMemo(
    () => [
      ...graph.nodes.map((node) => ({
        data: { id: node.id, label: node.label, type: node.type },
      })),
      ...graph.edges.map((edge) => ({
        data: { id: edge.id, source: edge.src, target: edge.dst, label: edge.type, confidence: edge.confidence },
      })),
    ],
    [graph.edges, graph.nodes],
  );

  useEffect(() => {
    if (!rootRef.current) return;
    const cy = cytoscape({
      container: rootRef.current,
      elements,
      style: [
        {
          selector: 'node',
          style: {
            label: 'data(label)',
            color: '#111',
            'background-color': (ele) => nodeColorByType(ele.data('type') as string),
            'text-wrap': 'wrap',
            'text-max-width': '160px',
            'font-size': '10px',
            width: 28,
            height: 28,
            'border-width': 1,
            'border-color': '#1d2330',
          },
        },
        {
          selector: 'edge',
          style: {
            width: 2,
            'line-color': '#6d7488',
            'target-arrow-shape': 'triangle',
            'target-arrow-color': '#6d7488',
            'curve-style': 'bezier',
            label: 'data(label)',
            color: '#9aa2b3',
            'font-size': '8px',
          },
        },
        {
          selector: '.selected',
          style: {
            'border-width': 3,
            'border-color': '#ffe066',
            'line-color': '#ffe066',
            'target-arrow-color': '#ffe066',
          },
        },
        {
          selector: '.highlighted',
          style: {
            'background-color': '#ffdd75',
            'line-color': '#ffdd75',
            'target-arrow-color': '#ffdd75',
          },
        },
      ],
      layout: { name: 'cose', animate: false, padding: 24 },
    });

    cy.on('tap', 'node', (event) => {
      onNodeSelect(event.target.id());
    });
    cy.on('tap', 'edge', (event) => {
      onEdgeSelect(event.target.id());
    });

    cyRef.current = cy;
    return () => {
      cy.destroy();
      cyRef.current = null;
    };
  }, [elements, onEdgeSelect, onNodeSelect]);

  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;
    cy.elements().removeClass('selected');
    cy.elements().removeClass('highlighted');
    if (selectedNodeId) {
      cy.getElementById(selectedNodeId).addClass('selected');
    }
    if (selectedEdgeId) {
      cy.getElementById(selectedEdgeId).addClass('selected');
    }
    for (const nodeId of highlightedNodeIds) {
      cy.getElementById(nodeId).addClass('highlighted');
    }
    for (const edgeId of highlightedEdgeIds) {
      cy.getElementById(edgeId).addClass('highlighted');
    }
  }, [highlightedEdgeIds, highlightedNodeIds, selectedEdgeId, selectedNodeId]);

  return <div className="graph-canvas" ref={rootRef} />;
}
