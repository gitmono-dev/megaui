"use client";

import { useEffect } from "react";
import {
  $createLineBreakNode,
  $getSelection,
  $isLineBreakNode,
  $isRangeSelection,
  $isTabNode,
  $isTextNode,
  COMMAND_PRIORITY_HIGH,
  KEY_BACKSPACE_COMMAND,
  KEY_ENTER_COMMAND,
  KEY_TAB_COMMAND,
  type LexicalNode,
  type TextNode,
} from "lexical";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import {
  $createMegaBlock,
  $isMegaBlockNode,
  $isMegaCodeBlockNode,
  $isMegaHrBlockNode,
  generateBlockId,
  type MegaBlockNode,
  type MegaCodeBlockNode,
} from "@megaui/content";

/** Package-internal. Starts at the node itself, so an empty code block is included. */
export function $megaCodeBlockFromNode(node: LexicalNode | null): MegaCodeBlockNode | null {
  let current: LexicalNode | null = node;
  while (current) {
    if ($isMegaCodeBlockNode(current)) return current;
    current = current.getParent();
  }
  return null;
}

function $codeFromSelection(): MegaCodeBlockNode | null {
  const selection = $getSelection();
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) return null;
  return $megaCodeBlockFromNode(selection.anchor.getNode());
}

function $atCodeStart(code: MegaCodeBlockNode): boolean {
  const selection = $getSelection();
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) return false;
  const node = selection.anchor.getNode();
  if (node.is(code)) return selection.anchor.offset === 0;
  if (!$isTextNode(node) || selection.anchor.offset !== 0) return false;
  let current: LexicalNode | null = node;
  while (current && !current.is(code)) {
    if (current.getPreviousSibling()) return false;
    current = current.getParent();
  }
  return current?.is(code) ?? false;
}

function $selectOwnTextEnd(block: MegaBlockNode): void {
  const children = block.getChildren();
  let lastInline: LexicalNode | null = null;
  for (const child of children) {
    if ($isMegaBlockNode(child) || $isMegaCodeBlockNode(child) || $isMegaHrBlockNode(child)) break;
    lastInline = child;
  }
  if ($isTextNode(lastInline)) {
    const size = lastInline.getTextContentSize();
    lastInline.select(size, size);
    return;
  }
  block.select(0, 0);
}

function $selectOwnTextStart(block: MegaBlockNode): void {
  const first = block.getFirstChild();
  if ($isTextNode(first)) {
    first.select(0, 0);
    return;
  }
  block.select(0, 0);
}

function $removeEmptyCode(code: MegaCodeBlockNode): void {
  const previous = code.getPreviousSibling();
  const next = code.getNextSibling();
  const parent = code.getParent();
  if ($isMegaBlockNode(previous)) {
    code.remove();
    $selectOwnTextEnd(previous);
    return;
  }
  if ($isMegaBlockNode(parent) && !$isMegaBlockNode(previous)) {
    code.remove();
    $selectOwnTextEnd(parent);
    return;
  }
  if ($isMegaBlockNode(next)) {
    code.remove();
    $selectOwnTextStart(next);
    return;
  }
  const fresh = $createMegaBlock("text", generateBlockId());
  code.replace(fresh);
  fresh.select(0, 0);
}

function $insertNewline(code: MegaCodeBlockNode): void {
  const selection = $getSelection();
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) return;
  const node = selection.anchor.getNode();
  if (node.is(code)) {
    const offset = selection.anchor.offset;
    code.splice(offset, 0, [$createLineBreakNode()]);
    code.select(offset + 1, offset + 1);
    return;
  }
  if (!$isTextNode(node)) return;
  const offset = selection.anchor.offset;
  const size = node.getTextContentSize();
  if (offset <= 0) {
    node.insertBefore($createLineBreakNode());
    node.select(0, 0);
    return;
  }
  if (offset >= size) {
    const lineBreak = $createLineBreakNode();
    node.insertAfter(lineBreak);
    code.select(lineBreak.getIndexWithinParent() + 1, lineBreak.getIndexWithinParent() + 1);
    return;
  }
  const [left] = node.splitText(offset);
  if (!left) return;
  const lineBreak = $createLineBreakNode();
  left.insertAfter(lineBreak);
  const right = lineBreak.getNextSibling();
  if ($isTextNode(right)) right.select(0, 0);
}

function $exitAfterCode(code: MegaCodeBlockNode): void {
  const created = $createMegaBlock("text", generateBlockId());
  code.insertAfter(created);
  created.select(0, 0);
}

function $lineStart(node: LexicalNode): LexicalNode {
  let current = node;
  while (true) {
    const previous = current.getPreviousSibling();
    if (!previous || $isLineBreakNode(previous)) return current;
    current = previous;
  }
}

function $dedentLine(): void {
  const selection = $getSelection();
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) return;
  const anchor = selection.anchor.getNode();
  const offset = selection.anchor.offset;
  const start = $lineStart(anchor);
  if ($isTabNode(start)) {
    start.remove();
    return;
  }
  if (!$isTextNode(start)) return;
  const text = start.getTextContent();
  const remove = text.startsWith("\t") ? 1 : Math.min(2, text.match(/^ */)?.[0].length ?? 0);
  if (remove === 0) return;
  const parent = start.getParent();
  const index = start.getIndexWithinParent();
  start.spliceText(0, remove, "");
  const current = parent?.getChildAtIndex(index) ?? start;
  if (anchor.is(start) && $isTextNode(current)) current.select(Math.max(0, offset - remove), Math.max(0, offset - remove));
  else if ($isTextNode(anchor) && anchor.isAttached()) anchor.select(offset, offset);
}

function $insertSpaces(): void {
  const selection = $getSelection();
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) return;
  selection.insertText("  ");
}

/** Document-preset keys inside a code block. Not mounted for comment or chat. */
export function CodeBlockKeyPlugin(): null {
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    const enter = editor.registerCommand(
      KEY_ENTER_COMMAND,
      (event) => {
        const code = $codeFromSelection();
        if (!code) return false;
        if (event?.metaKey || event?.ctrlKey) $exitAfterCode(code);
        else $insertNewline(code);
        event?.preventDefault();
        return true;
      },
      COMMAND_PRIORITY_HIGH,
    );
    const tab = editor.registerCommand(
      KEY_TAB_COMMAND,
      (event) => {
        if (!$codeFromSelection()) return false;
        if (event?.shiftKey) $dedentLine();
        else $insertSpaces();
        event?.preventDefault();
        return true;
      },
      COMMAND_PRIORITY_HIGH,
    );
    const backspace = editor.registerCommand(
      KEY_BACKSPACE_COMMAND,
      (event) => {
        const code = $codeFromSelection();
        if (!code) return false;
        if (code.getChildrenSize() === 0) $removeEmptyCode(code);
        else if (!$atCodeStart(code)) return false;
        event?.preventDefault();
        return true;
      },
      COMMAND_PRIORITY_HIGH,
    );
    return () => {
      enter();
      tab();
      backspace();
    };
  }, [editor]);
  return null;
}
