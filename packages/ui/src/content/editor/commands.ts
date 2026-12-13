/**
 * megaui:libs/react-shared/components/mega/content/commands.ts@0ff3a9d
 *
 * Ported pure Lexical `$`-prefixed command functions; the mega block vocabulary moves
 * to `@megaui/content`. Local extensions include outline tables and child placement
 * when splitting the root of a focused outline.
 */

import { $createLinkNode, $isAutoLinkNode, $isLinkNode, type LinkNode } from "@lexical/link";
import {
  $createTextNode,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  $isTextNode,
  type LexicalNode,
  type TextNode,
} from "lexical";
import type { Transformer } from "@lexical/markdown";
import {
  $createMegaBlock,
  $createMegaCodeBlock,
  $createMegaHrBlock,
  $createRoamTable,
  $isMegaBlockNode,
  $isMegaCodeBlockNode,
  $isMegaHrBlockNode,
  $isMegaOutlineTableNode,
  $isMegaTableBlockNode,
  $isRoamMacroNode,
  generateBlockId,
  type MegaBlockNode,
  type MegaBlockVariant,
} from "@megaui/content";

/** Returns the nearest MegaBlockNode owned by the outliner tree (root or nested). */
export function $getSelectedMegaBlock(): MegaBlockNode | null {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) {
    return null;
  }
  let node: LexicalNode | null = selection.anchor.getNode();
  while (node) {
    if ($isMegaBlockNode(node)) {
      const parent = node.getParent();
      if (parent && ($isMegaBlockNode(parent) || parent.getType() === "root")) {
        return node;
      }
    }
    node = node.getParent();
  }
  return null;
}

/** Collects direct nested MegaBlockNode children (preserves order). */
export function $getNestedMegaBlocks(block: MegaBlockNode): MegaBlockNode[] {
  return block.getChildren().filter($isMegaBlockNode);
}

/** Reads only direct TextNode children (excludes nested block text). */
export function $getMegaBlockInlineText(block: MegaBlockNode): string {
  return block
    .getChildren()
    .filter($isTextNode)
    .map((node) => node.getTextContent())
    .join("");
}

/** Select an empty sibling after non-text content, reusing one left by an earlier insertion. */
export function $selectFollowingMegaBlock(block: MegaBlockNode): MegaBlockNode {
  const sibling = block.getNextSibling();
  if ($isMegaBlockNode(sibling) && sibling.getVariant() === "text" && sibling.getChildrenSize() === 0) {
    sibling.selectStart();
    return sibling;
  }
  const next = $createMegaBlock("text", generateBlockId());
  block.insertAfter(next);
  next.selectStart();
  return next;
}

/** Removes only the leading prefix characters. Later inline nodes keep their text and format. */
function $deleteLeadingInlineChars(block: MegaBlockNode, count: number): void {
  let remaining = count;
  const selection = $getSelection();
  for (const child of block.getChildren()) {
    if (remaining <= 0) return;
    if ($isRoamMacroNode(child)) continue;
    if (!$isTextNode(child)) return;
    const size = child.getTextContentSize();
    if (size <= remaining) {
      remaining -= size;
      child.remove();
    } else {
      const key = child.getKey();
      child.spliceText(0, remaining, "");
      if ($isRangeSelection(selection)) {
        if (selection.anchor.key === key && selection.anchor.type === "text") {
          selection.anchor.offset = Math.max(0, selection.anchor.offset - remaining);
        }
        if (selection.focus.key === key && selection.focus.type === "text") {
          selection.focus.offset = Math.max(0, selection.focus.offset - remaining);
        }
      }
      return;
    }
  }
}

/** Indents a block under its previous sibling; nested children follow automatically. */
export function $indentMegaBlock(block: MegaBlockNode): boolean {
  const previous = block.getPreviousSibling();
  if (!$isMegaBlockNode(previous)) {
    return false;
  }
  previous.append(block);
  return true;
}

/** Outdents a block to sit after its parent; nested children follow automatically. */
export function $outdentMegaBlock(block: MegaBlockNode): boolean {
  const parent = block.getParent();
  if (!$isMegaBlockNode(parent)) {
    return false;
  }
  parent.insertAfter(block);
  return true;
}

/** Moves a block up among MegaBlockNode siblings only (ignores inline text nodes). */
export function $moveMegaBlockUp(block: MegaBlockNode): boolean {
  const previous = block.getPreviousSibling();
  if (!$isMegaBlockNode(previous)) {
    return false;
  }
  previous.insertBefore(block);
  return true;
}

/** Moves a block down among MegaBlockNode siblings only (ignores inline text nodes). */
export function $moveMegaBlockDown(block: MegaBlockNode): boolean {
  const next = block.getNextSibling();
  if (!$isMegaBlockNode(next)) {
    return false;
  }
  next.insertAfter(block);
  return true;
}

/** Merges into previous sibling block, or into parent when this is the first nested child. */
export function $mergeMegaBlockWithPrevious(block: MegaBlockNode): boolean {
  const previous = block.getPreviousSibling();
  if ($isMegaBlockNode(previous)) {
    // Move every child (text, ref/embed chips, nested blocks) — never flatten to
    // text-only, which would drop decorator nodes.
    for (const child of [...block.getChildren()]) {
      previous.append(child);
    }
    block.remove();
    previous.selectEnd();
    return true;
  }

  const parent = block.getParent();
  if ($isMegaBlockNode(parent)) {
    for (const child of [...block.getChildren()]) {
      parent.append(child);
    }
    block.remove();
    parent.selectEnd();
    return true;
  }

  return false;
}

function $isKeptOnSplit(node: LexicalNode): boolean {
  return (
    $isMegaBlockNode(node) ||
    $isMegaCodeBlockNode(node) ||
    $isMegaHrBlockNode(node) ||
    $isMegaTableBlockNode(node) ||
    $isMegaOutlineTableNode(node) ||
    $isRoamMacroNode(node) ||
    node.getType() === "paragraph"
  );
}

function $isChildBlock(node: LexicalNode): boolean {
  return (
    $isMegaBlockNode(node) ||
    $isMegaCodeBlockNode(node) ||
    $isMegaHrBlockNode(node) ||
    $isMegaTableBlockNode(node) ||
    $isMegaOutlineTableNode(node)
  );
}

function $insideParagraph(block: MegaBlockNode, node: LexicalNode): boolean {
  let current: LexicalNode | null = node;
  while (current && current !== block) {
    if (current.getType() === "paragraph") return true;
    current = current.getParent();
  }
  return false;
}

function $directChild(block: MegaBlockNode, node: LexicalNode): LexicalNode | null {
  let current: LexicalNode | null = node;
  while (current && current.getParent() !== block) current = current.getParent();
  return current;
}

function $linkShell(link: LinkNode): LinkNode {
  return $createLinkNode(link.getURL(), {
    rel: link.getRel(),
    target: link.getTarget(),
    title: link.getTitle(),
  });
}

/** A bisected autolink becomes an ordinary link so a partial URL keeps the original address. */
function $asStableLink(link: LinkNode): LinkNode {
  if (!$isAutoLinkNode(link)) return link;
  const stable = $linkShell(link);
  const children = link.getChildren();
  link.replace(stable);
  for (const child of children) stable.append(child);
  return stable;
}

function $bisectLink(link: LinkNode, text: TextNode, offset: number): LinkNode | null {
  const length = text.getTextContentSize();
  if (offset <= 0) return link;
  if (offset >= length && text.getNextSibling() === null) return null;
  const stable = $asStableLink(link);
  const anchor = stable.getChildren().find((child) => child.is(text) || child.getKey() === text.getKey()) ?? text;
  let rightText: TextNode | null = null;
  if ($isTextNode(anchor) && offset < anchor.getTextContentSize()) {
    rightText = anchor.splitText(offset)[1] ?? null;
  }
  const moving: LexicalNode[] = [];
  let passed = false;
  for (const child of stable.getChildren()) {
    if (child.is(anchor)) {
      passed = true;
      continue;
    }
    if (rightText && child.is(rightText)) {
      moving.push(child);
      passed = true;
      continue;
    }
    if (passed) moving.push(child);
  }
  if (moving.length === 0) return null;
  const next = $linkShell(stable);
  for (const child of moving) next.append(child);
  if (stable.getChildrenSize() === 0) stable.remove();
  return next;
}

function $placeSplitBlock(block: MegaBlockNode, newBlock: MegaBlockNode, placement: "sibling" | "child"): void {
  if (placement === "child") {
    const firstChild = block.getChildren().find($isChildBlock);
    if (firstChild) firstChild.insertBefore(newBlock);
    else block.append(newBlock);
    block.setCollapsed(false);
    return;
  }
  block.insertAfter(newBlock);
}

/**
 * Enter splits an outline block and keeps inline content.
 * Nested blocks and structural macros stay on the original block.
 * A paragraph wrapper keeps the previous text-only split.
 */
export function $splitMegaBlockAtSelection(placement: "sibling" | "child" = "sibling"): boolean {
  const selection = $getSelection();
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) return false;
  const block = $getSelectedMegaBlock();
  if (!block) return false;

  const anchor = selection.anchor.getNode();
  const offset = selection.anchor.offset;
  const inheritedListKind = placement === "sibling" && block.getListKind() === "ordered" ? "ordered" : null;
  const newBlock = $createMegaBlock("text", generateBlockId(), false, false, inheritedListKind);

  if ($isTextNode(anchor) && $insideParagraph(block, anchor)) {
    const fullText = anchor.getTextContent();
    anchor.setTextContent(fullText.slice(0, offset));
    const after = fullText.slice(offset);
    if (after.length > 0) newBlock.append($createTextNode(after));
    $placeSplitBlock(block, newBlock, placement);
    newBlock.selectStart();
    return true;
  }

  const fragment: LexicalNode[] = [];
  if (anchor.is(block)) {
    for (const child of block.getChildren().slice(offset)) {
      if (!$isKeptOnSplit(child)) fragment.push(child);
    }
  } else {
    const child = $directChild(block, anchor);
    if (!child) return false;
    const index = child.getIndexWithinParent();
    let moveFrom = index + 1;
    if ($isLinkNode(child) && $isTextNode(anchor)) {
      const right = $bisectLink(child, anchor, offset);
      if (right) {
        if (right.is(child)) moveFrom = index;
        else fragment.push(right);
      }
    } else if ($isTextNode(child) && child.is(anchor)) {
      if (offset <= 0) moveFrom = index;
      else if (offset < child.getTextContentSize()) {
        const right = child.splitText(offset)[1];
        if (right) fragment.push(right);
      }
    } else if (offset <= 0) {
      moveFrom = index;
    }
    for (const next of block.getChildren().slice(moveFrom)) {
      if (!$isKeptOnSplit(next) && !fragment.some((node) => node.is(next))) fragment.push(next);
    }
  }

  for (const node of fragment) newBlock.append(node);
  $placeSplitBlock(block, newBlock, placement);
  const next = newBlock.selectStart();
  if (!fragment.length && next.hasFormat("code")) next.toggleFormat("code");
  return true;
}

/** Sets the variant on the selected block (slash menu / markdown shortcuts). */
export function $setSelectedMegaBlockVariant(variant: MegaBlockVariant): boolean {
  const block = $getSelectedMegaBlock();
  if (!block) {
    return false;
  }
  block.setVariant(variant);
  if (variant !== "todo") {
    block.setTodoChecked(false);
  }
  return true;
}

/** Inserts a nested list-style child block under the current block. */
export function $insertNestedMegaListItem(listKind: "bullet" | "ordered" = "bullet"): boolean {
  const block = $getSelectedMegaBlock();
  if (!block) {
    return false;
  }
  const storedKind = listKind === "ordered" ? "ordered" : "bullet";
  const child = $createMegaBlock("text", generateBlockId(), false, false, storedKind);
  child.append($createTextNode(storedKind === "ordered" ? "1. " : "\u2022 "));
  block.append(child);
  child.selectEnd();
  return true;
}

export function $insertMegaCodeBlockSibling(language = "rust"): boolean {
  const block = $getSelectedMegaBlock();
  if (!block) {
    return false;
  }
  const code = $createMegaCodeBlock(generateBlockId(), language);
  code.append($createTextNode(""));
  block.insertAfter(code);
  code.selectStart();
  return true;
}

export function $insertMegaTableBlockSibling(): boolean {
  const block = $getSelectedMegaBlock();
  if (!block) {
    return false;
  }
  const { source, firstCell } = $createRoamTable(2, 2);
  block.insertAfter(source);
  firstCell.selectStart();
  return true;
}

export function $insertMegaHrBlockSibling(): boolean {
  const block = $getSelectedMegaBlock();
  if (!block) {
    return false;
  }
  const hr = $createMegaHrBlock(generateBlockId());
  block.insertAfter(hr);
  const next = hr.getNextSibling();
  if ($isMegaBlockNode(next)) {
    next.selectStart();
  } else {
    const fallback = $createMegaBlock("text", generateBlockId());
    hr.insertAfter(fallback);
    fallback.selectStart();
  }
  return true;
}

/** Ensures the editor root only contains mega blocks (seed helper for tests). */
export function $ensureRootMegaBlockTree(): void {
  const root = $getRoot();
  if (root.getChildren().length === 0) {
    root.append($createMegaBlock("text", generateBlockId()));
  }
}

type MarkdownMatch = {
  variant?: MegaBlockVariant;
  strip: number;
};

function readLinePrefix(text: string, pendingSpace = false): MarkdownMatch | null {
  const probe = pendingSpace ? `${text} ` : text;
  if (/^#\s/.test(probe)) {
    return { variant: "h1", strip: 2 };
  }
  if (/^##\s/.test(probe)) {
    return { variant: "h2", strip: 3 };
  }
  if (/^###\s/.test(probe)) {
    return { variant: "h3", strip: 4 };
  }
  if (/^>\s/.test(probe)) {
    return { variant: "quote", strip: 2 };
  }
  if (/^- \[[ xX]\]\s/.test(probe)) {
    return { variant: "todo", strip: 6 };
  }
  if (pendingSpace) {
    if (text === "#") {
      return { variant: "h1", strip: 2 };
    }
    if (text === "##") {
      return { variant: "h2", strip: 3 };
    }
    if (text === "###") {
      return { variant: "h3", strip: 4 };
    }
    if (text === ">") {
      return { variant: "quote", strip: 2 };
    }
    if (/^- \[[ xX]\]$/.test(text)) {
      return { variant: "todo", strip: 6 };
    }
  }
  return null;
}

/** Applies markdown line prefixes (#, ##, >, - [ ]) to the owning mega block variant. */
export function $applyMegaBlockMarkdownPrefix(pendingSpace = false): boolean {
  const block = $getSelectedMegaBlock();
  if (!block) {
    return false;
  }
  const text = $getMegaBlockInlineText(block);
  const match = readLinePrefix(text, pendingSpace);
  if (!match?.variant) {
    return false;
  }
  const removeCount = pendingSpace ? Math.max(0, match.strip - 1) : match.strip;
  block.setVariant(match.variant);
  if (match.variant === "todo") {
    const probe = pendingSpace ? `${text} ` : text;
    block.setTodoChecked(/^- \[[xX]\]\s/.test(probe) || /^- \[[xX]\]$/.test(text));
  } else {
    block.setTodoChecked(false);
  }
  $deleteLeadingInlineChars(block, removeCount);
  return true;
}

/** Markdown shortcut transformers for MegaContentEditor (variant mapping). */
export const MEGA_CONTENT_MARKDOWN_TRANSFORMERS: Transformer[] = [];
