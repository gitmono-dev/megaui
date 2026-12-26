import { generateBlockId } from "./block-id";

type Target = { targetDocId?: string; targetBlockId?: string };
export interface CopyNode extends Target {
  type: string;
  version: number;
  text?: string;
  blockId?: string;
  sourceBlockId?: string;
  children?: CopyNode[];
  variant?: string;
  collapsed?: boolean;
  blockRef?: Target & { label?: string; status?: string };
  embed?: Target;
  ref?: { kind: string; targetId?: string; targetTitle?: string };
}

export function walkCopy(nodes: CopyNode[], fn: (node: CopyNode) => void) {
  for (const node of nodes) {
    fn(node);
    if (node.children) walkCopy(node.children, fn);
  }
}

export function copyIds(nodes: CopyNode[]) {
  const ids = new Map<string, string>();
  walkCopy(nodes, (node) => {
    if (!node.blockId) return;
    if (ids.has(node.blockId)) throw new Error("Duplicate block ID");
    ids.set(node.blockId, generateBlockId());
  });
  return ids;
}
export type CopyMap = Map<string, { id: string; blocks: Map<string, string> }>;

export function copyOutline(
  nodes: CopyNode[],
  source: string,
  documents: CopyMap,
  copyPages = false,
) {
  const clone = structuredClone(nodes);
  const mapping = documents.get(source)!;
  walkCopy(clone, (node) => {
    if (node.blockId) node.blockId = mapping.blocks.get(node.blockId) ?? node.blockId;
    if (node.sourceBlockId)
      node.sourceBlockId = mapping.blocks.get(node.sourceBlockId) ?? node.sourceBlockId;
    if (node.ref?.kind === "doc" && node.ref.targetId && copyPages) {
      node.ref.targetId = documents.get(node.ref.targetId)?.id ?? node.ref.targetId;
    }
    for (const ref of [node.embed, node.blockRef]) {
      if (!ref?.targetDocId) continue;
      const target = documents.get(ref.targetDocId);
      if (!target) continue;
      if (ref.targetBlockId) {
        const id = target.blocks.get(ref.targetBlockId);
        if (!id) continue;
        ref.targetBlockId = id;
      } else if (!copyPages) continue;
      ref.targetDocId = target.id;
    }
    if (node.type === "mega-embed" && node.targetDocId && node.text) {
      const target = documents.get(node.targetDocId);
      const match = /\(\(([^()]+)\)\)/.exec(node.text);
      const block = match ? target?.blocks.get(match[1]!) : undefined;
      if (target && (block || (!match && copyPages))) {
        node.targetDocId = target.id;
        if (match && block) node.text = node.text.replace(match[0], "((" + block + "))");
      }
    }
  });
  return clone;
}

export function outlineTemplates(docs: readonly { id: string; title: string; body: string }[]) {
  const result: { source: string; block: string; title: string; name: string; nodes: CopyNode[] }[] = [];
  for (const doc of docs) {
    try {
      const root = JSON.parse(doc.body).root as CopyNode;
      walkCopy(root.children ?? [], (node) => {
        if (node.type !== "mega-block") return;
        const text = (node.children ?? [])
          .map((c) =>
            c.type === "text"
              ? c.text
              : c.type === "mega-ref" && c.ref?.kind === "doc"
                ? c.ref.targetTitle
                : "",
          )
          .join("");
        const name =
          /^(?:template::|模板::|#?(?:mega2|roam)\/templates\s+)\s*(.+)$/i.exec(text.trim())?.[1]?.trim() ??
          /^(.+?)\s+(?:#?(?:mega2|roam)\/templates|\[\[(?:mega2|roam)\/templates\]\])$/i.exec(text.trim())?.[1]?.trim();
        const nodes = (node.children ?? []).filter((child) => child.blockId);
        if (name && nodes.length && node.blockId)
          result.push({ name, block: node.blockId, source: doc.id, title: doc.title, nodes });
      });
    } catch {
      continue;
    }
  }
  return result;
}
