import {
  $addUpdateTag,
  $getSelection,
  $isRangeSelection,
  $isTextNode,
  $parseSerializedNode,
  COMMAND_PRIORITY_HIGH,
  COPY_COMMAND,
  PASTE_COMMAND,
  PASTE_TAG,
  type LexicalEditor,
  type LexicalNode,
} from "lexical";
import { mergeRegister } from "@lexical/utils";
import { $isMegaBlockNode, type MegaBlockNode } from "@megaui/content";
import { copyIds, copyOutline, type CopyNode } from "@megaui/core";
import { $getSelectedMegaBlock } from "../commands";
import { $isolateOutlineEdit } from "./outline-history";

const MIME = "application/x-megaui-outline";
const safeNodes = new Set([
  "mega-block",
  "mega-roam-macro",
  "mega-ref",
  "mega-block-ref",
  "mega-embed",
  "mega-code-block",
  "mega-hr-block",
  "linebreak",
  "text",
  "paragraph",
  "tab",
]);

function owner(node: LexicalNode): MegaBlockNode | null {
  if ($isMegaBlockNode(node)) return node;
  return node.getParents().find($isMegaBlockNode) ?? null;
}

export function $selectedBlocks() {
  const selection = $getSelection();
  if (!$isRangeSelection(selection) || selection.isCollapsed()) return [];
  const selected = new Set<MegaBlockNode>();
  for (const node of selection.getNodes()) {
    const block = owner(node);
    if (block) selected.add(block);
  }
  return [...selected];
}

function valid(node: CopyNode, depth = 0): boolean {
  if (depth > 36 || !node || !safeNodes.has(node.type) || node.version !== 1) return false;
  if (
    node.type === "mega-block" &&
    (!node.blockId || typeof node.blockId !== "string" || !Array.isArray(node.children))
  )
    return false;
  if (node.type === "text" && typeof node.text !== "string") return false;
  if (node.type === "mega-ref" && typeof node.ref?.targetTitle !== "string") return false;
  if (node.type === "mega-block-ref" && typeof node.blockRef?.targetBlockId !== "string")
    return false;
  return (
    node.children === undefined ||
    (Array.isArray(node.children) && node.children.every((child) => valid(child, depth + 1)))
  );
}

export function registerOutlineClipboard(editor: LexicalEditor) {
  const docId = () =>
    editor.getRootElement()?.closest<HTMLElement>("[data-doc-owner]")?.dataset.docOwner;
  return mergeRegister(
    editor.registerCommand(
      COPY_COMMAND,
      (event) => {
        const source = docId();
        if (
          !source ||
          !event ||
          !("clipboardData" in event) ||
          !event.clipboardData ||
          (event.target instanceof Element && event.target.closest("input, textarea"))
        )
          return false;
        const selection = $getSelection();
        if (!$isRangeSelection(selection) || selection.isCollapsed()) return false;
        const [start, end] = selection.isBackward()
          ? [selection.focus, selection.anchor]
          : [selection.anchor, selection.focus];
        const last = end.getNode();
        if (start.offset !== 0 || !$isTextNode(last) || end.offset !== last.getTextContentSize())
          return false;
        const firstBlock = owner(start.getNode());
        if (!firstBlock || firstBlock.getFirstChild()?.getKey() !== start.key) return false;
        if (last.getNextSibling() && !$isMegaBlockNode(last.getNextSibling())) return false;
        const blocks = $selectedBlocks();
        if (blocks.length < 2 && !firstBlock.getCollapsed()) return false;
        const selected = new Set(blocks.map((block) => block.getBlockId()));
        const rows: CopyNode[] = [];
        const find = (node: CopyNode) => {
          if (node.blockId && selected.has(node.blockId)) rows.push(node);
          else node.children?.forEach(find);
        };
        find(editor.getEditorState().toJSON().root as CopyNode);
        if (!rows.length || !rows.every((node) => valid(node))) return false;
        const lines: string[] = [];
        const emit = (row: CopyNode, depth: number) => {
          const label =
            row.children
              ?.filter((child) => !child.blockId)
              .map((c) => c.ref?.targetTitle ?? c.text ?? c.blockRef?.label ?? "")
              .join("") ?? "";
          lines.push("  ".repeat(depth) + "- " + label);
          row.children?.filter((child) => child.blockId).forEach((child) => emit(child, depth + 1));
        };
        rows.forEach((row) => emit(row, 0));
        event.clipboardData.setData(MIME, JSON.stringify({ source, rows }));
        event.clipboardData.setData("text/plain", lines.join("\n"));
        event.preventDefault();
        return true;
      },
      COMMAND_PRIORITY_HIGH,
    ),
    editor.registerCommand(
      PASTE_COMMAND,
      (event) => {
        const target = docId();
        if (
          !target ||
          !("clipboardData" in event) ||
          !event.clipboardData ||
          (event.target instanceof Element && event.target.closest("input, textarea"))
        )
          return false;
        const data = event.clipboardData;
        const raw = data.getData(MIME);
        const block = $getSelectedMegaBlock();
        const selection = $getSelection();
        if (
          !block ||
          !$isRangeSelection(selection) ||
          !selection.isCollapsed() ||
          selection.hasFormat("code")
        )
          return false;
        let copies: LexicalNode[];
        try {
          if (!raw || raw.length > 500000) return false;
          const { source, rows } = JSON.parse(raw) as { source: string; rows: CopyNode[] };
          if (
            typeof source !== "string" ||
            !Array.isArray(rows) ||
            !rows.length ||
            !rows.every((row) => row.type === "mega-block" && valid(row))
          )
            return false;
          const mapping = new Map([[source, { id: target, blocks: copyIds(rows) }]]);
          copies = copyOutline(rows, source, mapping).map((row) => $parseSerializedNode(row));
        } catch {
          return false;
        }
        event.preventDefault();
        $isolateOutlineEdit(editor);
        $addUpdateTag(PASTE_TAG);
        const focused =
          editor.getRootElement()?.closest<HTMLElement>('[data-mega-content="outliner"]')?.dataset
            .megaBlockFocus === block.getBlockId();
        if (focused) block.append(...copies);
        else {
          let anchor: LexicalNode = block;
          for (const row of copies) {
            anchor.insertAfter(row);
            anchor = row;
          }
          if (!block.getChildrenSize()) block.remove();
        }
        const last = copies.at(-1);
        if ($isMegaBlockNode(last)) last.selectEnd();
        return true;
      },
      COMMAND_PRIORITY_HIGH,
    ),
  );
}
