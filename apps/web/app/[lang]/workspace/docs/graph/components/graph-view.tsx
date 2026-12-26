"use client";

import {
  forceCenter,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type SimulationNodeDatum,
} from "d3-force";
import styles from "../graph.module.css";
import { useMemo, useState } from "react";
import {
  Handle,
  Controls,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";

import { MEGA_TOKENS } from "@megaui/ui/tokens";

export type ContentGraphNodeKind = "doc" | "issue" | "cl";
export type ContentGraphEdgeKind = "wikilink" | "embed";

export type ContentGraphNode = {
  id: string;
  kind: ContentGraphNodeKind;
  entityId: string;
  entityNumber?: number;
  title: string;
  href: string;
};

export type ContentGraphEdge = {
  id: string;
  kind: ContentGraphEdgeKind;
  sourceNodeId: string;
  targetNodeId: string;
};

export type ContentLinkGraph = {
  nodes: ContentGraphNode[];
  edges: ContentGraphEdge[];
};

export interface ContentLinkGraphLabels {
  empty: string;
  graphAriaLabel: string;
  legendCl: string;
  legendDoc: string;
  legendEmbed: string;
  legendIssue: string;
  legendWikilink: string;
  title: string;
  issueAriaLabel: string;
  clAriaLabel: string;
}

export interface ContentLinkGraphViewProps {
  graph: ContentLinkGraph;
  labels: ContentLinkGraphLabels;
  onNavigate(href: string): void;
}

function kindColor(kind: ContentGraphNode["kind"]): string {
  if (kind === "doc") return MEGA_TOKENS.accent;
  if (kind === "issue") return MEGA_TOKENS.success;
  return MEGA_TOKENS.merged;
}

type EntityNodeData = {
  radius: number;
  node: ContentGraphNode;
  onActivate(): void;
  issueAriaLabel: string;
  clAriaLabel: string;
};

function entityAriaLabel(
  node: ContentGraphNode,
  issueAriaLabel: string,
  clAriaLabel: string,
): string {
  if (node.kind === "cl") return clAriaLabel.replace("{publicId}", node.entityId);
  if (node.kind === "issue" && node.entityNumber !== undefined) {
    return issueAriaLabel.replace("{number}", String(node.entityNumber));
  }
  return node.title;
}

function EntityNode({ data }: NodeProps<Node<EntityNodeData>>) {
  const { node } = data;
  const color = kindColor(node.kind);
  const refLabel = entityAriaLabel(node, data.issueAriaLabel, data.clAriaLabel);
  return (
    <div
      aria-label={refLabel}
      data-kind={node.kind}
      data-mega-docs="graph-node"
      data-node-id={node.id}
      onClick={() => data.onActivate()}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          data.onActivate();
        }
      }}
      role="button"
      tabIndex={0}
      className={styles.node}
      title={node.title}
      style={{ color, width: data.radius * 2, height: data.radius * 2 }}
    >
      <Handle position={Position.Top} style={{ opacity: 0, top: "50%" }} type="target" />
      <span className={styles.label}>{node.title}</span>
      <Handle position={Position.Bottom} style={{ opacity: 0, bottom: "50%" }} type="source" />
    </div>
  );
}

const nodeTypes = { megaEntity: EntityNode };

type Point = SimulationNodeDatum & { id: string; degree: number };

export function ContentLinkGraphView({ graph, labels, onNavigate }: ContentLinkGraphViewProps) {
  const [active, setActive] = useState<string>();
  const layout = useMemo(() => {
    const points: Point[] = graph.nodes.map((node) => ({ id: node.id, degree: 0 }));
    const byId = new Map(points.map((point) => [point.id, point]));
    const links = graph.edges.map((edge) => {
      const source = byId.get(edge.sourceNodeId)!;
      const target = byId.get(edge.targetNodeId)!;
      source.degree++;
      target.degree++;
      return { source, target };
    });
    forceSimulation(points)
      .stop()
      .force("links", forceLink<Point, (typeof links)[number]>(links).distance(125))
      .force("charge", forceManyBody().strength(-340))
      .force("center", forceCenter())
      .force("x", forceX().strength(0.045))
      .force("y", forceY().strength(0.09))
      .force("separate", forceCollide(45))
      .tick(points.length > 500 ? 40 : 120);
    return byId;
  }, [graph]);
  if (!graph.nodes.length)
    return (
      <p data-mega-docs="graph-empty" className={styles.empty}>
        {labels.empty}
      </p>
    );
  const nearby = new Set([active]);
  const edges: Edge[] = graph.edges.map((edge) => {
    const focused = edge.sourceNodeId === active || edge.targetNodeId === active;
    if (focused) {
      nearby.add(edge.sourceNodeId);
      nearby.add(edge.targetNodeId);
    }
    return {
      id: edge.id,
      source: edge.sourceNodeId,
      target: edge.targetNodeId,
      type: "straight",
      style: {
        stroke: focused ? MEGA_TOKENS.accent : MEGA_TOKENS.muted,
        strokeDasharray: edge.kind === "embed" ? "4 4" : undefined,
        opacity: focused ? 1 : active ? 0.08 : 0.38,
        strokeWidth: focused ? 1.8 : 1,
      },
    };
  });
  const nodes: Node<EntityNodeData>[] = graph.nodes.map((node) => {
    const point = layout.get(node.id)!;
    const radius = 6 + Math.min(13, Math.sqrt(point.degree) * 2.4);
    return {
      id: node.id,
      type: "megaEntity",
      position: { x: point.x! - radius, y: point.y! - radius },
      zIndex: active === node.id ? 2 : 0,
      style: { opacity: !active || nearby.has(node.id) ? 1 : 0.22 },
      data: {
        node,
        radius,
        onActivate: () => onNavigate(node.href),
        issueAriaLabel: labels.issueAriaLabel,
        clAriaLabel: labels.clAriaLabel,
      },
    };
  });
  return (
    <section data-mega-docs="graph-view" className={styles.canvas}>
      <div
        aria-label={labels.graphAriaLabel}
        data-mega-docs="graph-flow"
        role="region"
        className={styles.canvas}
      >
        <ReactFlow
          edges={edges}
          nodes={nodes}
          nodeTypes={nodeTypes}
          nodesConnectable={false}
          nodesDraggable={false}
          elementsSelectable={false}
          fitView
          fitViewOptions={{ padding: 0.3, maxZoom: 1.25 }}
          onNodeMouseEnter={(_, node) => setActive(node.id)}
          onNodeMouseLeave={() => setActive(undefined)}
          minZoom={0.03}
          maxZoom={4}
          proOptions={{ hideAttribution: true }}
        >
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>
      <div className={styles.legend}>
        {(["doc", "issue", "cl"] as const).map((kind, i) => (
          <span key={kind}>
            <i style={{ background: kindColor(kind) }} />
            {[labels.legendDoc, labels.legendIssue, labels.legendCl][i]}
          </span>
        ))}
        <span>— {labels.legendWikilink}</span>
        <span>┄ {labels.legendEmbed}</span>
      </div>
    </section>
  );
}

export default ContentLinkGraphView;
