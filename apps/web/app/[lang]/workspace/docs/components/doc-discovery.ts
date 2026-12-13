import type { Doc } from "@megaui/core";

export function announceDocChange() {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel("megaui.doc-changes");
  channel.postMessage("invalidate");
  channel.close();
}

export type OutlinePart = {
  type: string;
  blockId?: string;
  variant?: string;
  todoChecked?: boolean;
  text?: string;
  format?: number | string;
  children?: OutlinePart[];
  ref?: { kind: string; targetId?: string; targetTitle: string };
  blockRef?: { targetDocId?: string; targetBlockId?: string; status?: string };
  targetDocId?: string;
  embed?: { targetDocId?: string };
};

export interface OutlineHit {
  doc: Doc;
  id: string;
  path: string[];
  parents: string[];
  text: string;
  task?: boolean;
  targets: Set<string>;
  inherited: Set<string>;
}

export function localDateKey(date: Date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

export function docHref(base: string, id: string, block?: string) {
  return (
    base + "/docs/" + encodeURIComponent(id) + (block ? "?block=" + encodeURIComponent(block) : "")
  );
}

export function countWords(text: string) {
  return text.replace(/\p{Script=Han}/gu, " $& ").match(/[\p{L}\p{N}]+/gu)?.length ?? 0;
}

export function readOutline(docs: readonly Doc[], accessible?: ReadonlyMap<string, string>) {
  const titles = accessible ?? new Map(docs.map((doc) => [doc.id, doc.title]));
  const hits: OutlineHit[] = [];
  const mentions = new Map<string, number>();
  const words = new Map<string, number>();
  for (const doc of docs) {
    let count = 0;
    function walk(
      node: OutlinePart,
      path: string[],
      inherited: Set<string>,
      parents: string[] = [],
    ) {
      if (!node || node.type === "mega-code-block" || !Array.isArray(node.children)) return;
      if (!node.blockId) {
        for (const child of node.children) walk(child, path, inherited, parents);
        return;
      }
      const targets = new Set<string>();
      const nested: OutlinePart[] = [];
      function inline(part: OutlinePart): string {
        if (part.blockId) {
          nested.push(part);
          return "";
        }
        if (part.type === "code" || (typeof part.format === "number" && part.format & 16))
          return "";
        if (part.type === "mega-roam-macro") return "";
        if (part.type === "linebreak") return "\n";
        const target =
          part.type === "mega-ref" && part.ref?.kind === "doc"
            ? part.ref.targetId
            : part.type === "mega-block-ref" &&
                (!part.blockRef?.status || part.blockRef.status === "ok")
              ? part.blockRef?.targetDocId
              : part.type === "mega-embed"
                ? (part.targetDocId ?? part.embed?.targetDocId)
                : undefined;
        if (target && titles.has(target)) {
          targets.add(target);
          mentions.set(target, (mentions.get(target) ?? 0) + 1);
          const isQuery = /^\{\{\s*(?:\[\[)?query/i.test(node.children?.[0]?.text ?? "");
          if (part.blockRef?.targetBlockId) {
            targets.add("block:" + part.blockRef.targetBlockId);
            if (isQuery) return "((" + part.blockRef.targetBlockId + "))";
          }
          return isQuery ? "[[" + titles.get(target)! + "]]" : titles.get(target)!;
        }
        if (
          part.type === "mega-ref" ||
          part.type === "mega-block-ref" ||
          part.type === "mega-embed"
        )
          return "";
        return part.text ?? part.children?.map(inline).join("") ?? "";
      }
      const text = node.children.map(inline).join("").trim();
      count += countWords(text);
      const macro = node.children.find(
        (n) =>
          n.type === "mega-roam-macro" && ["{{[[TODO]]}}", "{{[[DONE]]}}"].includes(n.text ?? ""),
      );
      hits.push({
        doc,
        id: node.blockId,
        path,
        parents,
        text,
        task: macro
          ? macro.text === "{{[[DONE]]}}"
          : node.variant === "todo"
            ? Boolean(node.todoChecked)
            : undefined,
        targets,
        inherited,
      });
      const ancestors = new Set([...inherited, ...targets]);
      for (const child of nested)
        walk(child, [...path, text], ancestors, [...parents, node.blockId]);
    }
    try {
      walk(JSON.parse(doc.body)?.root, [], new Set());
    } catch {
      /* Legacy non-JSON bodies have no block targets. */
    }
    words.set(doc.id, count);
  }
  return { hits, mentions, words };
}

export function matchBlocks(hits: OutlineHit[], input: string) {
  const q = input.trim().toLowerCase();
  return q ? hits.filter((hit) => hit.text.toLowerCase().includes(q)) : [];
}
