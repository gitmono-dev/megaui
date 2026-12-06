// megaui-only: cancel document/block/embed references when a target doc is deleted
// while preserving the human-readable text in place.
import { parseRoamEmbed } from "@megaui/content";
import { BLOCK_ID_SOURCE } from "@megaui/core";

const RAW_BLOCK_REF_PATTERN = new RegExp(`^\\(\\(${BLOCK_ID_SOURCE}\\)\\)$`);

type SerializedNode = Record<string, unknown> & {
  type?: string;
  text?: string;
  detail?: number;
  format?: number;
  mode?: string;
  style?: string;
  version?: number;
  blockId?: string;
  targetDocId?: string;
  label?: string;
  url?: string;
  ref?: {
    kind?: string;
    notation?: string;
    tagPrefix?: string;
    targetTitle?: string;
    targetId?: string;
  };
  blockRef?: {
    targetDocId?: string;
    targetBlockId?: string;
    label?: string;
    sourcePath?: string;
    status?: string;
  };
  embed?: {
    targetDocId?: string;
    targetBlockId?: string;
    label?: string;
  };
  children?: SerializedNode[];
};

export interface DeletedDocReferenceTarget {
  readonly docId: string;
  readonly docTitle: string;
  readonly blockTexts: ReadonlyMap<string, string>;
}

export interface UnlinkReferencesResult {
  readonly changed: boolean;
  readonly bodyJson: string;
  readonly unlinkedCount: number;
}

function makePlainTextNode(text: string): SerializedNode {
  return {
    type: "text",
    text,
    detail: 0,
    format: 0,
    mode: "normal",
    style: "",
    version: 1,
  };
}

function isPlainMergeableTextNode(node: SerializedNode | undefined): boolean {
  if (!node || node.type !== "text" || typeof node.text !== "string") return false;
  const format = node.format ?? 0;
  const style = node.style ?? "";
  const mode = node.mode ?? "normal";
  const detail = node.detail ?? 0;
  return format === 0 && style === "" && mode === "normal" && detail === 0;
}

function isRawBlockRefPlaceholder(label: string | undefined): boolean {
  if (!label) return true;
  const trimmed = label.trim();
  if (!trimmed) return true;
  return RAW_BLOCK_REF_PATTERN.test(trimmed);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isInternalDocUrl(url: string | undefined, docId: string): boolean {
  if (!url) return false;
  const encoded = encodeURIComponent(docId);
  const pattern = new RegExp(`/docs/(?:${escapeRegExp(docId)}|${escapeRegExp(encoded)})(?:[/?#]|$)`);
  return pattern.test(url);
}

function collectBlockInlinePlainText(node: SerializedNode): string {
  if (node.type === "mega-block") return "";
  if (node.type === "text" && typeof node.text === "string") return node.text;
  if (node.type === "linebreak") return " ";
  if (node.type === "mega-ref" && typeof node.ref?.targetTitle === "string") {
    return node.ref.targetTitle;
  }
  if (node.type === "mega-block-ref" && typeof node.blockRef?.label === "string") {
    return isRawBlockRefPlaceholder(node.blockRef.label) ? "" : node.blockRef.label;
  }
  if (node.type === "mega-embed") {
    if (typeof node.label === "string" && !isRawBlockRefPlaceholder(node.label)) {
      return node.label;
    }
    if (typeof node.embed?.label === "string" && !isRawBlockRefPlaceholder(node.embed.label)) {
      return node.embed.label;
    }
    return "";
  }
  if (!Array.isArray(node.children)) return "";
  return node.children.map(collectBlockInlinePlainText).join("");
}

/**
 * Extracts each indexed block's inline plain text from a document body before deletion
 * so incoming block references and block embeds can preserve the referenced wording.
 */
export function extractBlockInlineTexts(bodyJson: string): Map<string, string> {
  const map = new Map<string, string>();
  let root: SerializedNode | undefined;
  try {
    const parsed = JSON.parse(bodyJson) as { root?: SerializedNode };
    root = parsed.root;
  } catch {
    return map;
  }
  if (!root || typeof root !== "object") return map;

  const walk = (node: SerializedNode): void => {
    if (typeof node.blockId === "string" && node.blockId.length > 0) {
      if (node.type === "mega-block" && Array.isArray(node.children)) {
        const inline = node.children.map(collectBlockInlinePlainText).join("").trim();
        if (inline) map.set(node.blockId, inline);
      } else if (typeof node.text === "string" && node.text.trim()) {
        map.set(node.blockId, node.text.trim());
      }
    }
    if (Array.isArray(node.children)) {
      for (const child of node.children) {
        if (child && typeof child === "object") walk(child);
      }
    }
  };

  walk(root);
  return map;
}

function resolveEmbedPayload(
  node: SerializedNode,
): { targetDocId: string; targetBlockId?: string; label?: string } | null {
  if (typeof node.text === "string" && typeof node.targetDocId === "string") {
    return parseRoamEmbed(
      node.text,
      node.targetDocId,
      typeof node.label === "string" ? node.label : undefined,
    );
  }
  if (node.embed && typeof node.embed.targetDocId === "string") {
    return {
      targetDocId: node.embed.targetDocId,
      targetBlockId: node.embed.targetBlockId,
      label: node.embed.label,
    };
  }
  return null;
}

function pushWithMerge(target: SerializedNode[], node: SerializedNode): void {
  const prev = target[target.length - 1];
  if (isPlainMergeableTextNode(prev) && isPlainMergeableTextNode(node)) {
    target[target.length - 1] = {
      ...prev,
      text: `${prev!.text ?? ""}${node.text ?? ""}`,
    };
    return;
  }
  target.push(node);
}

/**
 * Rewrites a referring document's Lexical EditorState JSON so every reference to
 * `target.docId` (wikilinks, page tags, block references, page/block embeds, and
 * internal doc links) is unlinked into plain text while preserving visible wording.
 */
export function unlinkDeletedDocReferences(
  bodyJson: string,
  target: DeletedDocReferenceTarget,
): UnlinkReferencesResult {
  let parsed: { root?: SerializedNode };
  try {
    parsed = JSON.parse(bodyJson) as { root?: SerializedNode };
  } catch {
    return { changed: false, bodyJson, unlinkedCount: 0 };
  }
  if (!parsed || typeof parsed !== "object" || !parsed.root || typeof parsed.root !== "object") {
    return { changed: false, bodyJson, unlinkedCount: 0 };
  }

  let unlinkedCount = 0;

  const transformChildren = (children: SerializedNode[]): SerializedNode[] => {
    const out: SerializedNode[] = [];
    for (const child of children) {
      if (!child || typeof child !== "object") continue;

      if (
        child.type === "mega-ref" &&
        child.ref?.kind === "doc" &&
        child.ref.targetId === target.docId
      ) {
        unlinkedCount += 1;
        // Legacy tag references stored their `#` prefix at the end of the preceding text node.
        if (child.ref.notation === "tag" && child.ref.tagPrefix !== "inline") {
          const prev = out[out.length - 1];
          if (isPlainMergeableTextNode(prev) && typeof prev!.text === "string" && prev!.text.endsWith("#")) {
            const stripped = prev!.text.slice(0, -1);
            if (stripped.length === 0) out.pop();
            else out[out.length - 1] = { ...prev, text: stripped };
          }
        }
        const preserved =
          target.docTitle.trim() ||
          (typeof child.ref.targetTitle === "string" ? child.ref.targetTitle.trim() : "");
        if (preserved) {
          pushWithMerge(out, makePlainTextNode(preserved));
        }
        continue;
      }

      if (child.type === "mega-block-ref" && child.blockRef?.targetDocId === target.docId) {
        unlinkedCount += 1;
        const blockId = child.blockRef.targetBlockId ?? "";
        const liveBlockText = blockId ? target.blockTexts.get(blockId)?.trim() : undefined;
        const storedLabel = !isRawBlockRefPlaceholder(child.blockRef.label)
          ? child.blockRef.label?.trim()
          : undefined;
        const preserved = liveBlockText || storedLabel || target.docTitle.trim();
        if (preserved) {
          pushWithMerge(out, makePlainTextNode(preserved));
        }
        continue;
      }

      if (child.type === "mega-embed") {
        const embed = resolveEmbedPayload(child);
        if (embed && embed.targetDocId === target.docId) {
          unlinkedCount += 1;
          const liveBlockText = embed.targetBlockId
            ? target.blockTexts.get(embed.targetBlockId)?.trim()
            : undefined;
          const storedLabel = !isRawBlockRefPlaceholder(embed.label)
            ? embed.label?.trim()
            : undefined;
          const preserved = embed.targetBlockId
            ? liveBlockText || storedLabel || target.docTitle.trim()
            : target.docTitle.trim() || storedLabel || "";
          if (preserved) {
            pushWithMerge(out, makePlainTextNode(preserved));
          }
          continue;
        }
      }

      if (
        (child.type === "link" || child.type === "autolink") &&
        isInternalDocUrl(child.url, target.docId)
      ) {
        unlinkedCount += 1;
        const inner = Array.isArray(child.children) ? transformChildren(child.children) : [];
        if (inner.length > 0) {
          for (const innerChild of inner) pushWithMerge(out, innerChild);
        } else if (target.docTitle.trim()) {
          pushWithMerge(out, makePlainTextNode(target.docTitle.trim()));
        }
        continue;
      }

      if (Array.isArray(child.children)) {
        const nextChildren = transformChildren(child.children);
        pushWithMerge(out, { ...child, children: nextChildren });
      } else {
        pushWithMerge(out, child);
      }
    }
    return out;
  };

  const nextRoot: SerializedNode = Array.isArray(parsed.root.children)
    ? { ...parsed.root, children: transformChildren(parsed.root.children) }
    : parsed.root;

  if (unlinkedCount === 0) {
    return { changed: false, bodyJson, unlinkedCount: 0 };
  }

  return {
    changed: true,
    bodyJson: JSON.stringify({ ...parsed, root: nextRoot }),
    unlinkedCount,
  };
}
