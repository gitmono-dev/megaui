// megaui:apps/next-app/.../dep-graph.tsx@0ff3a9d (lean: no package navigate / MegaIcon)
"use client";

import dagre from "@dagrejs/dagre";
import { Network } from "lucide-react";
import { useMemo } from "react";
import {
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";

import type { DepEdge, DepHeat, DepNode } from "@megaui/core";

import shared from "../cl-subpage.module.css";
import styles from "../deps/deps.module.css";

export interface DepGraphLabels {
  ciTime: string;
  columnDownstream: string;
  columnThis: string;
  columnUpstream: string;
  compileTime: string;
  graphAriaLabel: string;
  hotConsumer: string;
  legendDownstream: string;
  legendThis: string;
  legendUpstream: string;
  rebuilt: string;
  title: string;
}

export interface DepGraphProps {
  edges: readonly DepEdge[];
  labels: DepGraphLabels;
  nodes: readonly DepNode[];
}

const NODE_WIDTH = 120;
const NODE_HEIGHT = 40;

function heatStroke(heat: DepHeat): { color: string; dash?: string; width: number } {
  if (heat === "high") return { color: "var(--mega-danger)", width: 2.2 };
  if (heat === "low") return { color: "var(--mega-warning)", width: 1.5 };
  if (heat === "none") return { color: "var(--mega-muted)", dash: "4 4", width: 1.5 };
  return { color: "var(--mega-muted)", width: 1.5 };
}

type PackageNodeData = { depNode: DepNode };

function PackageNode({ data }: NodeProps<Node<PackageNodeData>>) {
  const { depNode } = data;
  return (
    <div
      className={styles.node}
      data-kind={depNode.kind}
      data-mega-cls="dep-node"
      style={{ height: NODE_HEIGHT, width: NODE_WIDTH }}
    >
      <Handle position={Position.Left} style={{ opacity: 0 }} type="target" />
      <span className={styles.nodeLabel}>{depNode.label}</span>
      {depNode.kloc ? <span className={styles.nodeMeta}>{depNode.kloc}</span> : null}
      <Handle position={Position.Right} style={{ opacity: 0 }} type="source" />
    </div>
  );
}

const nodeTypes = { megaPackage: PackageNode };

const LEGEND = [
  { kind: "upstream", labelKey: "legendUpstream" },
  { kind: "this", labelKey: "legendThis" },
  { kind: "downstream", labelKey: "legendDownstream" },
] as const;

/** ADR-WS-06: React Flow + dagre LR layout — three ranks (upstream / this / downstream). */
export function DepGraph({ edges, labels, nodes }: DepGraphProps) {
  const layout = useMemo(() => {
    const graph = new dagre.graphlib.Graph();
    graph.setGraph({ rankdir: "LR", nodesep: 42, ranksep: 120 });
    graph.setDefaultEdgeLabel(() => ({}));
    for (const node of nodes) graph.setNode(node.id, { width: NODE_WIDTH, height: NODE_HEIGHT });
    for (const edge of edges) graph.setEdge(edge.from, edge.to);
    dagre.layout(graph);

    const flowNodes: Node<PackageNodeData>[] = nodes.map((depNode) => {
      const position = graph.node(depNode.id);
      return {
        id: depNode.id,
        type: "megaPackage",
        position: { x: position.x - NODE_WIDTH / 2, y: position.y - NODE_HEIGHT / 2 },
        data: { depNode },
        draggable: false,
        connectable: false,
      };
    });

    const flowEdges: Edge[] = edges.map((depEdge) => {
      const stroke = heatStroke(depEdge.heat);
      return {
        id: depEdge.id,
        source: depEdge.from,
        target: depEdge.to,
        label: depEdge.via,
        labelStyle: {
          fill: "var(--mega-muted)",
          fontFamily: "var(--mega-font-mono)",
          fontSize: "var(--mega-control-font-size)",
        },
        labelBgStyle: { fill: "transparent" },
        style: { stroke: stroke.color, strokeDasharray: stroke.dash, strokeWidth: stroke.width },
        markerEnd: { type: MarkerType.ArrowClosed, color: stroke.color, height: 14, width: 14 },
      };
    });

    return { flowNodes, flowEdges };
  }, [edges, nodes]);

  const downstream = nodes.filter((node) => node.kind === "downstream");
  const hotEdges = edges.filter((edge) => edge.heat === "high");
  const hotLabel = hotEdges
    .map((edge) => nodes.find((node) => node.id === edge.to)?.label ?? edge.to)
    .join(", ");

  return (
    <section className={shared.panel} data-mega-cls="dep-graph">
      <header className={shared.panelHeader}>
        <div className={styles.titleGroup}>
          <h2 className={shared.panelTitle}>
            <Network aria-hidden size={16} />
            {labels.title}
          </h2>
          <span className={shared.muted}>· {labels.compileTime}</span>
        </div>
        <ul className={styles.legend}>
          {LEGEND.map((entry) => (
            <li className={styles.legendItem} data-kind={entry.kind} key={entry.kind}>
              <span aria-hidden="true" className={styles.legendSwatch} />
              {labels[entry.labelKey]}
            </li>
          ))}
        </ul>
      </header>

      <div className={styles.canvasWrap}>
        <div aria-hidden="true" className={styles.columnHeaders}>
          <span className={styles.columnLabel}>{labels.columnUpstream}</span>
          <span className={`${styles.columnLabel} ${styles.columnThis}`}>{labels.columnThis}</span>
          <span className={styles.columnLabel}>{labels.columnDownstream}</span>
        </div>
        <div
          aria-label={labels.graphAriaLabel}
          className={styles.flowContainer}
          data-mega-cls="dep-flow"
          role="img"
        >
          <ReactFlow
            edges={layout.flowEdges}
            fitView
            fitViewOptions={{ padding: 0.2 }}
            maxZoom={2}
            minZoom={0.4}
            nodes={layout.flowNodes}
            nodeTypes={nodeTypes}
            nodesConnectable={false}
            nodesDraggable={false}
            proOptions={{ hideAttribution: true }}
          />
        </div>
      </div>

      <footer className={styles.summaryBar} data-mega-cls="dep-summary">
        <span>{labels.rebuilt.replace("{count}", String(downstream.length))}</span>
        <span>
          · {labels.hotConsumer.replace("{count}", String(hotEdges.length)).replace("{name}", hotLabel || "—")}
        </span>
        <span>· {labels.ciTime.replace("{duration}", "—")}</span>
      </footer>
    </section>
  );
}

export default DepGraph;
