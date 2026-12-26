"use client";

import { useEffect } from "react";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import {
  $createRangeSelection,
  $getNodeByKey,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isLineBreakNode,
  $isRangeSelection,
  $isTextNode,
  $setSelection,
  COLLABORATION_TAG,
  COMPOSITION_END_TAG,
  HISTORIC_TAG,
  HISTORY_PUSH_TAG,
  PASTE_TAG,
  TEXT_TYPE_TO_FORMAT,
  type LexicalEditor,
  type LexicalNode,
  type TextFormatType,
  type TextNode,
} from "lexical";
import { generateBlockId } from "@megaui/core";
import { $isolateOutlineEdit } from "./outline-history";
import { $createMegaBlock } from "@megaui/content";
import { $megaCodeBlockFromNode } from "./code-block";

/** Side-bar mirror writes this tag. Typing in the mirror does not. */
const MIRROR_SYNC_TAG = "mega-mirror-sync";

const FORMATS: ReadonlyArray<{ tag: string; format: TextFormatType }> = [
  { tag: "**", format: "bold" },
  { tag: "__", format: "italic" },
  { tag: "^^", format: "highlight" },
  { tag: "~~", format: "strikethrough" },
  { tag: "`", format: "code" },
];

const BY_CLOSE_CHAR = new Map<string, Array<{ tag: string; format: TextFormatType }>>();
for (const format of FORMATS) {
  const close = format.tag[format.tag.length - 1] ?? "";
  const list = BY_CLOSE_CHAR.get(close) ?? [];
  list.push(format);
  BY_CLOSE_CHAR.set(close, list);
}

/**
 * Document-preset inline marks. A typed closing marker converts the span.
 * Loading, paste, collaboration, history, and mirror sync do not.
 */
export function InlineFormatPlugin() {
  const [editor] = useLexicalComposerContext();
  useEffect(() => registerInlineFormats(editor), [editor]);
  return null;
}

export function registerInlineFormats(editor: LexicalEditor): () => void {
  return editor.registerUpdateListener(({ tags, dirtyLeaves, editorState, prevEditorState }) => {
    if (
      tags.has(COLLABORATION_TAG) ||
      tags.has(HISTORIC_TAG) ||
      tags.has(HISTORY_PUSH_TAG) ||
      tags.has(PASTE_TAG) ||
      tags.has(MIRROR_SYNC_TAG)
    ) return;
    if (editor.isComposing() && !tags.has(COMPOSITION_END_TAG)) return;
    const selection = editorState.read($getSelection);
    const previous = prevEditorState.read($getSelection);
    if (!$isRangeSelection(previous) || !$isRangeSelection(selection) || !selection.isCollapsed()) return;
    if (selection.is(previous) && !tags.has(COMPOSITION_END_TAG)) return;
    const anchorKey = selection.anchor.key;
    if (!dirtyLeaves.has(anchorKey)) return;
    const described = editorState.read(() => {
      const node = selection.anchor.getNode();
      return { text: $isTextNode(node), code: $isTextNode(node) && node.hasFormat("code") };
    });
    if (!described.text || described.code) return;
    const previousWasCode = prevEditorState.read(() => {
      const node = previous.anchor.getNode();
      return $isTextNode(node) && node.hasFormat("code") && previous.anchor.offset < node.getTextContentSize();
    });
    if (previousWasCode) {
      editor.update(() => {
        const latest = $getNodeByKey(anchorKey);
        const codeBit = TEXT_TYPE_TO_FORMAT.code;
        if ($isTextNode(latest) && codeBit !== undefined && !latest.hasFormat("code")) latest.setFormat(latest.getFormat() | codeBit);
      });
      return;
    }
    if (!tags.has(COMPOSITION_END_TAG) && parentOffset(editorState, selection) !== parentOffset(prevEditorState, previous) + 1) return;
    const offset = selection.anchor.offset;
    editor.update(() => {
      const latest = $getNodeByKey(anchorKey);
      if (!$isTextNode(latest)) return;
      if (!$convertTypedMark(latest, offset)) return;
      $isolateOutlineEdit(editor);
    });
  });
}

function $coalesceClosingMark(anchor: TextNode): TextNode {
  if (anchor.getTextContentSize() !== 1) return anchor;
  const char = anchor.getTextContent();
  const matchers = BY_CLOSE_CHAR.get(char);
  const previous = anchor.getPreviousSibling();
  if (!matchers || !$isTextNode(previous) || previous.hasFormat("code")) return anchor;
  const prev = previous.getTextContent();
  if (!matchers.some((matcher) => matcher.tag.length > 1 && prev.endsWith(matcher.tag.slice(0, -1)))) return anchor;
  const next = prev + char;
  previous.setTextContent(next);
  previous.select(next.length, next.length);
  anchor.remove();
  return previous;
}

function $convertTypedMark(anchor: TextNode, offset: number): boolean {
  if (anchor.hasFormat("code") || $isBlockedParent(anchor)) return false;
  const coalesced = $coalesceClosingMark(anchor);
  if (coalesced !== anchor) offset = coalesced.getTextContentSize();
  const found = $findMark(coalesced, offset);
  if (!found) return false;
  if ($getRoot().getChildren().some((node) => node.getType() === "paragraph")) $promoteRootParagraphs();
  const open = found.open.getLatest();
  const close = found.close.getLatest();
  if (!$isTextNode(open) || !$isTextNode(close)) return false;
  return $applyMark(open, close, found.openIndex, found.closeIndex, found.tag, found.format);
}

function $isBlockedParent(anchor: TextNode): boolean {
  return $megaCodeBlockFromNode(anchor) !== null || anchor.getParent()?.getType() === "code";
}

function $findMark(anchor: TextNode, offset: number): {
  open: TextNode;
  close: TextNode;
  openIndex: number;
  closeIndex: number;
  tag: string;
  format: TextFormatType;
} | null {
  const text = anchor.getTextContent();
  const closeEnd = offset - 1;
  const closeChar = text[closeEnd];
  if (!closeChar) return null;
  const matchers = BY_CLOSE_CHAR.get(closeChar);
  if (!matchers) return null;
  for (const matcher of matchers) {
    const tag = matcher.tag;
    const closeIndex = closeEnd - tag.length + 1;
    if (closeIndex < 0 || text.slice(closeIndex, closeIndex + tag.length) !== tag) continue;
    if (text[closeIndex - 1] === " ") continue;
    let open: TextNode | null = anchor;
    let openIndex = indexOfOpen(text, closeIndex, tag);
    if (openIndex < 0) {
      let sibling: LexicalNode | null = anchor.getPreviousSibling();
      while (sibling) {
        if ($isLineBreakNode(sibling)) break;
        if ($isTextNode(sibling)) {
          if (sibling.hasFormat("code")) break;
          open = sibling;
          openIndex = indexOfOpen(sibling.getTextContent(), sibling.getTextContentSize(), tag);
          if (openIndex >= 0) break;
        }
        sibling = sibling.getPreviousSibling();
      }
    }
    if (!open || openIndex < 0) continue;
    if (open === anchor && openIndex + tag.length === closeIndex) continue;
    const openText = open.getTextContent();
    if (openText[openIndex - 1] === closeChar) continue;
    if (matcher.format !== "code" && unclosedBacktick(open, openIndex)) continue;
    return { open, close: anchor, openIndex, closeIndex, tag, format: matcher.format };
  }
  return null;
}

function indexOfOpen(text: string, max: number, tag: string): number {
  for (let end = max; end >= tag.length; end -= 1) {
    const start = end - tag.length;
    if (text.slice(start, start + tag.length) === tag && text[start + tag.length] !== " ") return start;
  }
  return -1;
}

function unclosedBacktick(node: TextNode, offset: number): boolean {
  const text = node.getTextContent();
  let count = 0;
  for (let i = 0; i < offset; i += 1) if (text[i] === "`") count += 1;
  return count % 2 === 1;
}

function $applyMark(open: TextNode, close: TextNode, openIndex: number, closeIndex: number, tag: string, format: TextFormatType): boolean {
  const closeText = close.getTextContent();
  const withoutClose = closeText.slice(0, closeIndex) + closeText.slice(closeIndex + tag.length);
  close.setTextContent(withoutClose);
  const openText = open === close ? withoutClose : open.getTextContent();
  open.setTextContent(openText.slice(0, openIndex) + openText.slice(openIndex + tag.length));
  const selection = $createRangeSelection();
  const closeEnd = closeIndex + tag.length - 1;
  const end = closeEnd - tag.length * (open === close ? 2 : 1) + 1;
  selection.anchor.set(open.getKey(), openIndex, "text");
  selection.focus.set(close.getKey(), end, "text");
  $setSelection(selection);
  selection.formatText(format, TEXT_TYPE_TO_FORMAT[format]);
  selection.anchor.set(selection.focus.key, selection.focus.offset, selection.focus.type);
  if (selection.hasFormat(format)) selection.toggleFormat(format);
  return true;
}

function parentOffset(state: { read: <T>(fn: () => T) => T }, selection: { anchor: { getNode: () => LexicalNode; offset: number; type: string } }): number {
  return state.read(() => {
    const node = selection.anchor.getNode();
    let offset = 0;
    if ($isTextNode(node)) offset = selection.anchor.offset;
    else if ($isElementNode(node)) {
      for (const child of node.getChildren().slice(0, selection.anchor.offset)) offset += child.getTextContentSize();
    }
    for (let sibling = node.getPreviousSibling(); sibling; sibling = sibling.getPreviousSibling()) {
      offset += sibling.getTextContentSize();
    }
    return offset;
  });
}

function $promoteRootParagraphs(): void {
  for (const child of [...$getRoot().getChildren()]) {
    if (child.getType() !== "paragraph" || !$isElementNode(child)) continue;
    const block = $createMegaBlock("text", generateBlockId());
    const children = child.getChildren();
    child.replace(block);
    block.append(...children);
  }
}
