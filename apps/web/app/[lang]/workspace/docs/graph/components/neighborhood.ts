import type { ContentLinkGraph } from "./graph-view";

export function neighborhood(
  graph: ContentLinkGraph,
  docId: string | null,
  orphans: boolean,
  daily: boolean,
) {
  const root = docId
    ? graph.nodes.find((node) => node.kind === "doc" && node.entityId === docId)?.id
    : null;
  if (docId && !root) return { nodes: [], edges: [] };
  const valid = new Set(
    graph.nodes
      .filter(
        (node) =>
          daily ||
          node.kind !== "doc" ||
          node.id === root ||
          !/^\d{4}-\d{2}-\d{2}$/.test(node.title),
      )
      .map((node) => node.id),
  );
  const edges = graph.edges.filter(
    (edge) =>
      valid.has(edge.sourceNodeId) &&
      valid.has(edge.targetNodeId) &&
      (!root || edge.sourceNodeId === root || edge.targetNodeId === root),
  );
  const linked = new Set(edges.flatMap((edge) => [edge.sourceNodeId, edge.targetNodeId]));
  const nodes = graph.nodes.filter(
    (node) =>
      valid.has(node.id) &&
      (root ? node.id === root || linked.has(node.id) : orphans || linked.has(node.id)),
  );
  return { nodes, edges };
}
