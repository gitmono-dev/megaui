// megaui-only: keeps the document outliner in MegaBlockNode mode on multi-line,
// Roam Research, and HTML pastes, and repairs any root-level ParagraphNode.
"use client";

import { useEffect } from "react";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { $createLinkNode, $isAutoLinkNode, $isLinkNode, type LinkNode } from "@lexical/link";
import { $isTableCellNode } from "@lexical/table";
import {
  $addUpdateTag,
  $createLineBreakNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isEventFromEmbeddedInput,
  $isParagraphNode,
  $isRangeSelection,
  $isTextNode,
  COLLABORATION_TAG,
  COMMAND_PRIORITY_LOW,
  PASTE_COMMAND,
  PASTE_TAG,
  TEXT_TYPE_TO_FORMAT,
  type LexicalEditor,
  type LexicalNode,
  type ParagraphNode,
  type TextNode,
} from "lexical";
import {
  $createMegaBlock,
  $createMegaCodeBlock,
  $createMegaHrBlock,
  $isMegaBlockNode,
  $isMegaCodeBlockNode,
  $isMegaHrBlockNode,
  $isMegaOutlineTableNode,
  $isMegaTableBlockNode,
  $isRoamMacroNode,
  generateBlockId,
  type MegaBlockNode,
  type MegaBlockVariant,
  type MegaListKind,
} from "@megaui/content";
import { $getSelectedMegaBlock, $selectFollowingMegaBlock } from "../commands";
import { registerOutlineClipboard } from "./outline-clipboard";
import { $megaCodeBlockFromNode } from "./code-block";

const MAX_PASTE_DEPTH = 32;
const MAX_LINK_URL_LENGTH = 2_048;

const IGNORED_HTML_TAGS = new Set([
  "head",
  "link",
  "meta",
  "noscript",
  "script",
  "style",
  "template",
  "title",
]);

const BLOCK_HTML_TAGS = new Set([
  "address",
  "article",
  "aside",
  "blockquote",
  "br",
  "dd",
  "div",
  "dl",
  "dt",
  "fieldset",
  "figcaption",
  "figure",
  "footer",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "header",
  "hr",
  "li",
  "main",
  "nav",
  "ol",
  "p",
  "pre",
  "section",
  "table",
  "tr",
  "ul",
]);

const STRUCTURAL_CONTAINER_TAGS = new Set([
  "article",
  "aside",
  "blockquote",
  "dd",
  "div",
  "dl",
  "dt",
  "figcaption",
  "figure",
  "footer",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "header",
  "hr",
  "li",
  "main",
  "nav",
  "ol",
  "p",
  "pre",
  "section",
  "table",
  "tbody",
  "td",
  "tfoot",
  "th",
  "thead",
  "tr",
  "ul",
]);

const BULLET_LINE = /^([ \t]*)(?:[-*•])(?:\s+(.*)|)$/;
const ORDERED_LINE = /^([ \t]*)\d+\.\s+(.*)$/;
const FENCE_OPEN = /^(`{3,})([A-Za-z0-9_+.#-]*)\s*$/;
const FENCE_CLOSE = /^`+$/;

export type PasteInline =
  | { kind: "text"; text: string; format: number }
  | { kind: "link"; url: string; children: PasteInline[] }
  | { kind: "linebreak" };

export type PasteBlockNode = {
  kind: "block";
  variant: MegaBlockVariant;
  listKind: MegaListKind | null;
  inlines: PasteInline[];
  children: PasteBlock[];
};

export type PasteBlock =
  | PasteBlockNode
  | { kind: "code"; language: string; code: string; fenceLength?: number }
  | { kind: "hr" };

function normalizeSafeExternalUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_LINK_URL_LENGTH) return null;
  try {
    const parsed = new URL(trimmed);
    if (!["http:", "https:", "mailto:"].includes(parsed.protocol)) return null;
    if (parsed.username || parsed.password) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function measureIndent(raw: string): number {
  let width = 0;
  for (const ch of raw) {
    width += ch === "\t" ? 4 : 1;
  }
  return width;
}

function stripLeadingIndent(line: string, maxSpaces: number): string {
  let remaining = maxSpaces;
  let index = 0;
  while (index < line.length && remaining > 0) {
    if (line[index] === "\t") {
      remaining -= 4;
      index += 1;
    } else if (line[index] === " ") {
      remaining -= 1;
      index += 1;
    } else {
      break;
    }
  }
  return line.slice(index);
}

function maxBlockDepth(blocks: readonly PasteBlock[], current = 0): number {
  let deepest = current;
  for (const item of blocks) {
    if (item.kind === "block" && item.children.length > 0) {
      deepest = Math.max(deepest, maxBlockDepth(item.children, current + 1));
    }
  }
  return deepest;
}

function trimEdgeLineBreaks(inlines: PasteInline[]): PasteInline[] {
  let start = 0;
  let end = inlines.length;
  while (start < end && inlines[start]?.kind === "linebreak") start += 1;
  while (end > start && inlines[end - 1]?.kind === "linebreak") end -= 1;
  return inlines.slice(start, end);
}

function hasVisibleInlineContent(inlines: readonly PasteInline[]): boolean {
  for (const item of inlines) {
    if (item.kind === "text" && item.text.trim().length > 0) return true;
    if (item.kind === "link" && hasVisibleInlineContent(item.children)) return true;
  }
  return false;
}

function collapseHtmlWhitespace(text: string): string {
  return text.replace(/[\r\n\t]+/g, " ").replace(/ {2,}/g, " ");
}

function extractInlineStyleFormat(element: HTMLElement): number {
  let mask = 0;
  const tag = element.tagName.toLowerCase();
  if (tag === "b" || tag === "strong") mask |= TEXT_TYPE_TO_FORMAT.bold ?? 0;
  if (tag === "i" || tag === "em") mask |= TEXT_TYPE_TO_FORMAT.italic ?? 0;
  if (tag === "s" || tag === "del" || tag === "strike") mask |= TEXT_TYPE_TO_FORMAT.strikethrough ?? 0;
  if (tag === "code" || tag === "kbd") mask |= TEXT_TYPE_TO_FORMAT.code ?? 0;
  if (tag === "mark") mask |= TEXT_TYPE_TO_FORMAT.highlight ?? 0;
  if (tag === "u") mask |= TEXT_TYPE_TO_FORMAT.underline ?? 0;

  const weight = element.style?.fontWeight?.trim().toLowerCase() ?? "";
  if (weight === "bold" || weight === "bolder" || (Number(weight) >= 600 && Number.isFinite(Number(weight)))) {
    mask |= TEXT_TYPE_TO_FORMAT.bold ?? 0;
  }
  const fontStyle = element.style?.fontStyle?.trim().toLowerCase() ?? "";
  if (fontStyle === "italic" || fontStyle === "oblique") {
    mask |= TEXT_TYPE_TO_FORMAT.italic ?? 0;
  }
  const decoration = (element.style?.textDecoration || element.style?.textDecorationLine || "").toLowerCase();
  if (decoration.includes("line-through")) {
    mask |= TEXT_TYPE_TO_FORMAT.strikethrough ?? 0;
  }
  return mask;
}

function headingVariantForTag(tag: string): MegaBlockVariant | null {
  if (tag === "h1") return "h1";
  if (tag === "h2") return "h2";
  if (tag === "h3" || tag === "h4" || tag === "h5" || tag === "h6") return "h3";
  return null;
}

function isElementNodeDom(node: Node): node is HTMLElement {
  return node.nodeType === Node.ELEMENT_NODE;
}

function isTextNodeDom(node: Node): node is Text {
  return node.nodeType === Node.TEXT_NODE;
}

function containsStructuralBlock(element: HTMLElement): boolean {
  for (const child of Array.from(element.childNodes)) {
    if (!isElementNodeDom(child)) continue;
    const tag = child.tagName.toLowerCase();
    if (STRUCTURAL_CONTAINER_TAGS.has(tag) || containsStructuralBlock(child)) return true;
  }
  return false;
}

function collectInlinesFromNode(
  node: Node,
  format: number,
  inLink: boolean,
  out: PasteInline[],
): void {
  if (isTextNodeDom(node)) {
    const collapsed = collapseHtmlWhitespace(node.textContent ?? "");
    if (!collapsed) return;
    if (collapsed === " " && (out.length === 0 || out[out.length - 1]?.kind === "linebreak")) return;
    const previous = out[out.length - 1];
    if (previous?.kind === "text" && previous.format === format) {
      previous.text += collapsed;
    } else {
      out.push({ kind: "text", text: collapsed, format });
    }
    return;
  }
  if (!isElementNodeDom(node)) return;
  const tag = node.tagName.toLowerCase();
  if (IGNORED_HTML_TAGS.has(tag)) return;
  if (tag === "br") {
    out.push({ kind: "linebreak" });
    return;
  }
  const nextFormat = format | extractInlineStyleFormat(node);
  const codeBit = TEXT_TYPE_TO_FORMAT.code ?? 0;
  const inCode = (nextFormat & codeBit) !== 0;

  if (tag === "a" && !inLink && !inCode) {
    const safeUrl = normalizeSafeExternalUrl(node.getAttribute("href"));
    if (safeUrl) {
      const linkChildren: PasteInline[] = [];
      for (const child of Array.from(node.childNodes)) {
        collectInlinesFromNode(child, nextFormat, true, linkChildren);
      }
      if (hasVisibleInlineContent(linkChildren)) {
        out.push({ kind: "link", url: safeUrl, children: linkChildren });
      }
      return;
    }
  }

  for (const child of Array.from(node.childNodes)) {
    collectInlinesFromNode(child, nextFormat, inLink, out);
  }
}

function parsePreElement(element: HTMLElement): PasteBlock | null {
  const codeEl = element.querySelector("code");
  const raw = (codeEl ?? element).textContent ?? "";
  const normalized = raw.replace(/\r\n?/g, "\n").replace(/\n$/, "");
  if (!normalized.trim()) return null;
  const className = `${codeEl?.className ?? ""} ${element.className ?? ""}`;
  const langMatch = /(?:language-|lang-)([A-Za-z0-9_+.#-]+)/.exec(className);
  return { kind: "code", language: langMatch?.[1] ?? "", code: normalized };
}

function parseListElement(listEl: HTMLElement, depth: number): PasteBlock[] {
  const listKind: MegaListKind | null = listEl.tagName.toLowerCase() === "ol" ? "ordered" : null;
  const items: PasteBlock[] = [];
  for (const child of Array.from(listEl.childNodes)) {
    if (!isElementNodeDom(child)) continue;
    const tag = child.tagName.toLowerCase();
    if (tag === "li") {
      const parsed = parseListItem(child, listKind, depth);
      items.push(...parsed);
    } else if (tag === "ul" || tag === "ol") {
      // Roam / Quill / Google Docs often emit `<li>Parent</li><ul><li>Child</li></ul>`.
      const nested = parseListElement(child, Math.min(depth + 1, MAX_PASTE_DEPTH));
      const previous = items[items.length - 1];
      if (previous?.kind === "block" && depth < MAX_PASTE_DEPTH) {
        previous.children.push(...nested);
      } else {
        items.push(...nested);
      }
    }
  }
  return items;
}

function parseListItem(li: HTMLElement, listKind: MegaListKind | null, depth: number): PasteBlock[] {
  const inlines: PasteInline[] = [];
  const children: PasteBlock[] = [];
  let variant: MegaBlockVariant = "text";

  const appendParagraphSeparator = () => {
    if (inlines.length > 0 && inlines[inlines.length - 1]?.kind !== "linebreak") {
      inlines.push({ kind: "linebreak" });
    }
  };

  const visitLiChild = (node: Node) => {
    if (isTextNodeDom(node)) {
      collectInlinesFromNode(node, 0, false, inlines);
      return;
    }
    if (!isElementNodeDom(node)) return;
    const tag = node.tagName.toLowerCase();
    if (IGNORED_HTML_TAGS.has(tag)) return;
    if (tag === "ul" || tag === "ol") {
      children.push(...parseListElement(node, Math.min(depth + 1, MAX_PASTE_DEPTH)));
      return;
    }
    if (tag === "pre") {
      const codeBlock = parsePreElement(node);
      if (codeBlock) children.push(codeBlock);
      return;
    }
    if (tag === "hr") {
      children.push({ kind: "hr" });
      return;
    }
    const heading = headingVariantForTag(tag);
    if (heading) {
      if (inlines.length === 0) variant = heading;
      else appendParagraphSeparator();
      for (const grand of Array.from(node.childNodes)) collectInlinesFromNode(grand, 0, false, inlines);
      return;
    }
    if (tag === "blockquote") {
      if (inlines.length === 0) variant = "quote";
      else appendParagraphSeparator();
      for (const grand of Array.from(node.childNodes)) visitLiChild(grand);
      return;
    }
    if (tag === "p" || tag === "div" || tag === "section" || tag === "article") {
      if (containsStructuralBlock(node)) {
        for (const grand of Array.from(node.childNodes)) visitLiChild(grand);
      } else {
        appendParagraphSeparator();
        for (const grand of Array.from(node.childNodes)) collectInlinesFromNode(grand, 0, false, inlines);
      }
      return;
    }
    collectInlinesFromNode(node, 0, false, inlines);
  };

  for (const child of Array.from(li.childNodes)) {
    visitLiChild(child);
  }

  const trimmed = trimEdgeLineBreaks(inlines);
  if (!hasVisibleInlineContent(trimmed)) {
    if (children.length > 0) return children;
    return [];
  }
  const block: PasteBlockNode = {
    kind: "block",
    variant,
    listKind,
    inlines: trimmed,
    children: depth < MAX_PASTE_DEPTH ? children : [],
  };
  return depth < MAX_PASTE_DEPTH ? [block] : [block, ...children];
}

function parseContainerBlocks(container: HTMLElement, depth: number): PasteBlock[] {
  const blocks: PasteBlock[] = [];
  let inlineBuffer: PasteInline[] = [];

  const flushInlineBuffer = (variant: MegaBlockVariant = "text") => {
    const trimmed = trimEdgeLineBreaks(inlineBuffer);
    inlineBuffer = [];
    if (!hasVisibleInlineContent(trimmed)) return;
    blocks.push({ kind: "block", variant, listKind: null, inlines: trimmed, children: [] });
  };

  for (const child of Array.from(container.childNodes)) {
    if (isTextNodeDom(child)) {
      collectInlinesFromNode(child, 0, false, inlineBuffer);
      continue;
    }
    if (!isElementNodeDom(child)) continue;
    const tag = child.tagName.toLowerCase();
    if (IGNORED_HTML_TAGS.has(tag)) continue;

    if (tag === "ul" || tag === "ol") {
      flushInlineBuffer();
      blocks.push(...parseListElement(child, depth));
      continue;
    }
    if (tag === "li") {
      flushInlineBuffer();
      blocks.push(...parseListItem(child, null, depth));
      continue;
    }
    if (tag === "pre") {
      flushInlineBuffer();
      const codeBlock = parsePreElement(child);
      if (codeBlock) blocks.push(codeBlock);
      continue;
    }
    if (tag === "hr") {
      flushInlineBuffer();
      blocks.push({ kind: "hr" });
      continue;
    }
    const heading = headingVariantForTag(tag);
    if (heading) {
      flushInlineBuffer();
      const headingInlines: PasteInline[] = [];
      for (const grand of Array.from(child.childNodes)) collectInlinesFromNode(grand, 0, false, headingInlines);
      const trimmed = trimEdgeLineBreaks(headingInlines);
      if (hasVisibleInlineContent(trimmed)) {
        blocks.push({ kind: "block", variant: heading, listKind: null, inlines: trimmed, children: [] });
      }
      continue;
    }
    if (tag === "blockquote") {
      flushInlineBuffer();
      const quoteBlocks = parseContainerBlocks(child, depth);
      for (const item of quoteBlocks) {
        if (item.kind === "block" && item.variant === "text") item.variant = "quote";
        blocks.push(item);
      }
      continue;
    }
    if (tag === "table" || tag === "thead" || tag === "tbody" || tag === "tfoot") {
      flushInlineBuffer();
      blocks.push(...parseContainerBlocks(child, depth));
      continue;
    }
    if (tag === "tr") {
      flushInlineBuffer();
      const cells = Array.from(child.children)
        .filter((cell) => ["td", "th"].includes(cell.tagName.toLowerCase()))
        .map((cell) => (cell.textContent ?? "").trim())
        .filter(Boolean);
      if (cells.length > 0) {
        blocks.push({
          kind: "block",
          variant: "text",
          listKind: null,
          inlines: [{ kind: "text", text: cells.join(" | "), format: 0 }],
          children: [],
        });
      }
      continue;
    }
    if (STRUCTURAL_CONTAINER_TAGS.has(tag)) {
      flushInlineBuffer();
      if (containsStructuralBlock(child)) {
        blocks.push(...parseContainerBlocks(child, depth));
      } else {
        const innerInlines: PasteInline[] = [];
        for (const grand of Array.from(child.childNodes)) collectInlinesFromNode(grand, 0, false, innerInlines);
        const trimmed = trimEdgeLineBreaks(innerInlines);
        if (hasVisibleInlineContent(trimmed)) {
          blocks.push({ kind: "block", variant: "text", listKind: null, inlines: trimmed, children: [] });
        }
      }
      continue;
    }
    collectInlinesFromNode(child, 0, false, inlineBuffer);
  }

  flushInlineBuffer();
  return blocks;
}

export function parseHtmlOutline(html: string): {
  blocks: PasteBlock[];
  hasListStructure: boolean;
  hasBlockStructure: boolean;
} | null {
  if (!html.trim()) return null;
  const doc = new DOMParser().parseFromString(html, "text/html");
  const body = doc.body;
  if (!body) return null;

  let hasListStructure = false;
  let hasBlockStructure = false;
  for (const el of Array.from(body.querySelectorAll("*"))) {
    const tag = el.tagName.toLowerCase();
    if (tag === "ul" || tag === "ol" || tag === "li") hasListStructure = true;
    if (BLOCK_HTML_TAGS.has(tag)) hasBlockStructure = true;
  }

  const blocks = parseContainerBlocks(body, 0);
  if (blocks.length === 0) return null;
  return { blocks, hasListStructure, hasBlockStructure };
}

export function parsePlainTextOutline(plain: string): {
  blocks: PasteBlock[];
  isBulletOutline: boolean;
} | null {
  const normalized = plain.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const nonEmptyLines = lines.filter((line) => line.trim().length > 0);
  if (nonEmptyLines.length === 0) return null;

  const isMultiLine = lines.length > 1;
  if (!isMultiLine) return null;

  const bulletCount = nonEmptyLines.filter((line) => BULLET_LINE.test(line)).length;
  const orderedCount = nonEmptyLines.filter((line) => ORDERED_LINE.test(line)).length;
  const isBulletOutline = bulletCount > 0 && (bulletCount + orderedCount) * 2 >= nonEmptyLines.length;

  const roots: PasteBlock[] = [];
  const stack: Array<{ indent: number; block: PasteBlockNode }> = [];

  const attachBlock = (indent: number, item: PasteBlock) => {
    while (stack.length > 0 && stack[stack.length - 1]!.indent >= indent) {
      stack.pop();
    }
    if (stack.length === 0) {
      roots.push(item);
    } else if (stack.length < MAX_PASTE_DEPTH) {
      stack[stack.length - 1]!.block.children.push(item);
    } else {
      stack[MAX_PASTE_DEPTH - 1]!.block.children.push(item);
    }
    if (item.kind === "block" && stack.length < MAX_PASTE_DEPTH) {
      stack.push({ indent, block: item });
    }
  };

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i]!;
    if (rawLine.trim().length === 0) continue;

    const bulletMatch = isBulletOutline ? BULLET_LINE.exec(rawLine) : null;
    const orderedMatch = !bulletMatch && isMultiLine ? ORDERED_LINE.exec(rawLine) : null;
    const leadingSpaces = /^([ \t]*)/.exec(rawLine)?.[1] ?? "";
    const indent = measureIndent(leadingSpaces);
    const bodyText = bulletMatch
      ? (bulletMatch[2] ?? "")
      : orderedMatch
        ? (orderedMatch[2] ?? "")
        : rawLine.trim();

    const fenceOpen = FENCE_OPEN.exec(bodyText.trim());
    if (fenceOpen) {
      const fenceIndent = indent + (bulletMatch ? 2 : 0);
      const codeLines: string[] = [];
      let closed = false;
      for (let j = i + 1; j < lines.length; j += 1) {
        if (lines[j]!.trim().startsWith(fenceOpen[1]!) && FENCE_CLOSE.test(lines[j]!.trim())) {
          i = j;
          closed = true;
          break;
        }
        codeLines.push(stripLeadingIndent(lines[j]!, fenceIndent));
      }
      if (closed) {
        attachBlock(indent, { kind: "code", language: fenceOpen[2] ?? "", fenceLength: fenceOpen[1]!.length, code: codeLines.join("\n") });
        continue;
      }
    }

    if (bulletMatch) {
      const text = (bulletMatch[2] ?? "").trim();
      const block: PasteBlockNode = {
        kind: "block",
        variant: "text",
        listKind: null,
        inlines: text ? [{ kind: "text", text, format: 0 }] : [],
        children: [],
      };
      attachBlock(indent, block);
      continue;
    }

    if (orderedMatch) {
      const text = (orderedMatch[2] ?? "").trim();
      const block: PasteBlockNode = {
        kind: "block",
        variant: "text",
        listKind: "ordered",
        inlines: text ? [{ kind: "text", text, format: 0 }] : [],
        children: [],
      };
      attachBlock(indent, block);
      continue;
    }

    // Continuation line inside a Roam bullet block (indented without `- `).
    const top = stack[stack.length - 1];
    if (isBulletOutline && top && indent > top.indent) {
      if (top.block.inlines.length > 0) {
        top.block.inlines.push({ kind: "linebreak" });
      }
      top.block.inlines.push({ kind: "text", text: rawLine.trim(), format: 0 });
      continue;
    }

    const block: PasteBlockNode = {
      kind: "block",
      variant: "text",
      listKind: null,
      inlines: [{ kind: "text", text: rawLine.trim(), format: 0 }],
      children: [],
    };
    attachBlock(indent, block);
  }

  return roots.length > 0 ? { blocks: roots, isBulletOutline } : null;
}

export function parseClipboardOutline(html: string, plain: string): PasteBlock[] | null {
  const htmlResult = html.trim() ? parseHtmlOutline(html) : null;
  const plainResult = plain.trim() ? parsePlainTextOutline(plain) : null;

  if (!htmlResult || !htmlResult.hasBlockStructure) {
    return plainResult?.blocks ?? null;
  }

  if (htmlResult.hasListStructure) {
    if (plainResult && maxBlockDepth(htmlResult.blocks) === 0 && maxBlockDepth(plainResult.blocks) > 0) {
      return plainResult.blocks;
    }
    return htmlResult.blocks;
  }

  if (plainResult?.isBulletOutline) {
    return plainResult.blocks;
  }

  return htmlResult.blocks;
}

function $sameNamespaceLexical(raw: string, namespace: string): boolean {
  if (!raw) return false;
  try {
    const parsed = JSON.parse(raw) as { namespace?: unknown };
    return typeof parsed.namespace === "string" && parsed.namespace === namespace;
  } catch {
    return false;
  }
}

function $isChildContainer(node: LexicalNode): boolean {
  return (
    $isMegaBlockNode(node) ||
    $isMegaCodeBlockNode(node) ||
    $isMegaHrBlockNode(node) ||
    $isMegaTableBlockNode(node) ||
    $isMegaOutlineTableNode(node)
  );
}

function $isBlockedSelection(): boolean {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) return true;
  const anchor = selection.anchor.getNode();
  const focus = selection.focus.getNode();
  if ($megaCodeBlockFromNode(anchor) || $megaCodeBlockFromNode(focus)) return true;
  if ($isTextNode(anchor) && anchor.hasFormat("code")) return true;
  if ($isTextNode(focus) && focus.hasFormat("code")) return true;
  if (selection.getNodes().some((node) => $megaCodeBlockFromNode(node) !== null || ($isTextNode(node) && node.hasFormat("code")))) {
    return true;
  }
  for (const endpoint of [anchor, focus]) {
    let cursor: LexicalNode | null = endpoint;
    while (cursor) {
      if ($isTableCellNode(cursor)) return true;
      cursor = cursor.getParent();
    }
  }
  return false;
}

function $promoteSingleRootParagraph(paragraph: ParagraphNode): MegaBlockNode {
  const selection = $getSelection();
  const paragraphKey = paragraph.getKey();
  const anchorOnParagraph = $isRangeSelection(selection) && selection.anchor.type === "element" && selection.anchor.key === paragraphKey
    ? selection.anchor.offset
    : null;
  const focusOnParagraph = $isRangeSelection(selection) && selection.focus.type === "element" && selection.focus.key === paragraphKey
    ? selection.focus.offset
    : null;

  const block = $createMegaBlock("text", generateBlockId());
  const children = paragraph.getChildren();
  paragraph.replace(block);
  if (children.length > 0) block.append(...children);

  if ($isRangeSelection(selection)) {
    const blockKey = block.getKey();
    if (anchorOnParagraph !== null) {
      selection.anchor.set(blockKey, Math.min(anchorOnParagraph, block.getChildrenSize()), "element");
    }
    if (focusOnParagraph !== null) {
      selection.focus.set(blockKey, Math.min(focusOnParagraph, block.getChildrenSize()), "element");
    }
  }
  return block;
}

export function $promoteRootParagraphs(): void {
  for (const child of [...$getRoot().getChildren()]) {
    if ($isParagraphNode(child)) {
      $promoteSingleRootParagraph(child);
    }
  }
}

function $materializeInline(item: PasteInline): LexicalNode | null {
  if (item.kind === "linebreak") return $createLineBreakNode();
  if (item.kind === "text") {
    const node = $createTextNode(item.text);
    if (item.format) node.setFormat(item.format);
    return node;
  }
  const link = $createLinkNode(item.url);
  for (const child of item.children) {
    const built = $materializeInline(child);
    if (built) link.append(built);
  }
  return link.getChildrenSize() > 0 ? link : null;
}

function $materializeInlines(inlines: readonly PasteInline[]): LexicalNode[] {
  const nodes: LexicalNode[] = [];
  for (const item of inlines) {
    const built = $materializeInline(item);
    if (built) nodes.push(built);
  }
  return nodes;
}

function $materializeBlock(item: PasteBlock): LexicalNode {
  if (item.kind === "code") {
    const code = $createMegaCodeBlock(generateBlockId(), item.language).setFenceLength(item.fenceLength ?? 3);
    item.code.split("\n").forEach((line, index) => {
      if (index) code.append($createLineBreakNode());
      if (line) code.append($createTextNode(line));
    });
    return code;
  }
  if (item.kind === "hr") {
    return $createMegaHrBlock(generateBlockId());
  }
  const block = $createMegaBlock(item.variant, generateBlockId(), false, false, item.listKind);
  const inlineNodes = $materializeInlines(item.inlines);
  if (inlineNodes.length > 0) block.append(...inlineNodes);
  for (const child of item.children) {
    block.append($materializeBlock(child));
  }
  return block;
}

function $insertNodesBeforeFirstChildContainer(block: MegaBlockNode, nodes: LexicalNode[]): void {
  if (nodes.length === 0) return;
  const firstContainer = block.getChildren().find($isChildContainer);
  if (firstContainer) {
    for (const node of nodes) firstContainer.insertBefore(node);
  } else {
    block.append(...nodes);
  }
}

function $isBlockInlineEmpty(block: MegaBlockNode): boolean {
  if (block.getTableSource()) return false;
  for (const child of block.getChildren()) {
    if ($isChildContainer(child)) break;
    if ($isRoamMacroNode(child)) return false;
    if ($isTextNode(child)) {
      if (child.getTextContent().length > 0) return false;
      continue;
    }
    return false;
  }
  return true;
}

function $directChildOf(block: MegaBlockNode, node: LexicalNode): LexicalNode | null {
  let current: LexicalNode | null = node;
  while (current && current.getParent() !== block) current = current.getParent();
  return current;
}

function $cloneLinkShell(link: LinkNode): LinkNode {
  return $createLinkNode(link.getURL(), {
    rel: link.getRel(),
    target: link.getTarget(),
    title: link.getTitle(),
  });
}

function $splitLinkAt(link: LinkNode, text: TextNode, offset: number): LinkNode | null {
  if (offset <= 0) return link;
  if (offset >= text.getTextContentSize() && text.getNextSibling() === null) return null;
  let target: LinkNode = link;
  if ($isAutoLinkNode(link)) {
    const stable = $cloneLinkShell(link);
    const children = link.getChildren();
    link.replace(stable);
    for (const child of children) stable.append(child);
    target = stable;
  }
  const anchor = target.getChildren().find((child) => child.is(text) || child.getKey() === text.getKey()) ?? text;
  let rightText: TextNode | null = null;
  if ($isTextNode(anchor) && offset < anchor.getTextContentSize()) {
    rightText = anchor.splitText(offset)[1] ?? null;
  }
  const moving: LexicalNode[] = [];
  let passed = false;
  for (const child of target.getChildren()) {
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
  const next = $cloneLinkShell(target);
  for (const child of moving) next.append(child);
  if (target.getChildrenSize() === 0) target.remove();
  return next;
}

function $splitBlockInlinesAtSelection(block: MegaBlockNode): { atStart: boolean; trailing: LexicalNode[] } {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) return { atStart: false, trailing: [] };

  const anchor = selection.anchor.getNode();
  const offset = selection.anchor.offset;
  const children = block.getChildren();

  if (anchor.is(block)) {
    const before = children.slice(0, offset).filter((node) => !$isChildContainer(node) && !$isRoamMacroNode(node));
    const trailing = children.slice(offset).filter((node) => !$isChildContainer(node) && !$isRoamMacroNode(node));
    for (const node of trailing) node.remove();
    return { atStart: before.length === 0, trailing };
  }

  const direct = $directChildOf(block, anchor);
  if (!direct) return { atStart: false, trailing: [] };

  const index = direct.getIndexWithinParent();
  let moveFrom = index + 1;
  const trailing: LexicalNode[] = [];

  if ($isLinkNode(direct) && $isTextNode(anchor)) {
    const right = $splitLinkAt(direct, anchor, offset);
    if (right) {
      if (right.is(direct)) moveFrom = index;
      else trailing.push(right);
    }
  } else if ($isTextNode(direct) && direct.is(anchor)) {
    if (offset <= 0) {
      moveFrom = index;
    } else if (offset < direct.getTextContentSize()) {
      const right = direct.splitText(offset)[1];
      if (right) trailing.push(right);
    }
  } else if (offset <= 0) {
    moveFrom = index;
  }

  for (const next of block.getChildren().slice(moveFrom)) {
    if (!$isChildContainer(next) && !$isRoamMacroNode(next) && !trailing.some((node) => node.is(next))) {
      trailing.push(next);
    }
  }
  for (const node of trailing) node.remove();

  const remainingBefore = block.getChildren().filter((node) => !$isChildContainer(node) && !$isRoamMacroNode(node));
  return { atStart: remainingBefore.length === 0, trailing };
}

function $selectEndOfBlockInline(node: LexicalNode): void {
  if ($isMegaHrBlockNode(node)) {
    const parent = node.getParent();
    if ($isMegaBlockNode(parent)) {
      $selectFollowingMegaBlock(parent);
    } else {
      const next = node.getNextSibling();
      if ($isMegaBlockNode(next)) {
        next.selectStart();
      } else {
        const fallback = $createMegaBlock("text", generateBlockId());
        node.insertAfter(fallback);
        fallback.selectStart();
      }
    }
    return;
  }
  if ($isMegaCodeBlockNode(node)) {
    node.selectEnd();
    return;
  }
  if (!$isMegaBlockNode(node)) return;

  const children = node.getChildren();
  let lastInlineIndex = -1;
  for (let i = 0; i < children.length; i += 1) {
    if ($isChildContainer(children[i]!)) break;
    lastInlineIndex = i;
  }
  if (lastInlineIndex < 0) {
    node.select(0, 0);
    return;
  }
  const lastInline = children[lastInlineIndex]!;
  if ($isTextNode(lastInline)) {
    const len = lastInline.getTextContentSize();
    lastInline.select(len, len);
  } else if ($isElementNode(lastInline)) {
    lastInline.selectEnd();
  } else {
    node.select(lastInlineIndex + 1, lastInlineIndex + 1);
  }
}

function $deepestLastBlock(node: LexicalNode): LexicalNode {
  if (!$isMegaBlockNode(node)) return node;
  const childContainers = node.getChildren().filter($isChildContainer);
  if (childContainers.length === 0) return node;
  return $deepestLastBlock(childContainers[childContainers.length - 1]!);
}

function $insertPasteBlocks(blocks: readonly PasteBlock[], focusedBlockId: string | null): boolean {
  if (blocks.length === 0) return false;

  const selection = $getSelection();
  if (!$isRangeSelection(selection)) return false;

  if (!selection.isCollapsed()) {
    selection.removeText();
  }
  $promoteRootParagraphs();

  let currentBlock = $getSelectedMegaBlock();
  if (!currentBlock) {
    const root = $getRoot();
    const first = root.getFirstChild();
    if ($isMegaBlockNode(first)) {
      currentBlock = first;
    } else {
      currentBlock = $createMegaBlock("text", generateBlockId());
      root.append(currentBlock);
    }
    currentBlock.selectStart();
  }

  const keepInsideFocused = Boolean(focusedBlockId && focusedBlockId === currentBlock.getBlockId());
  const firstItem = blocks[0]!;
  const restItems = blocks.slice(1);
  const inlineEmpty = $isBlockInlineEmpty(currentBlock);

  const insertFollowing = (anchor: MegaBlockNode, siblings: LexicalNode[]) => {
    if (siblings.length === 0) return;
    if (keepInsideFocused) {
      $insertNodesBeforeFirstChildContainer(anchor, siblings);
      anchor.setCollapsed(false);
    } else {
      let cursor: LexicalNode = anchor;
      for (const sibling of siblings) {
        cursor.insertAfter(sibling);
        cursor = sibling;
      }
    }
  };

  if (inlineEmpty) {
    if (firstItem.kind === "block") {
      // Remove blank text placeholders before child containers while keeping blockId.
      for (const child of [...currentBlock.getChildren()]) {
        if ($isChildContainer(child)) break;
        if ($isTextNode(child) && child.getTextContent().length === 0) child.remove();
      }
      if (firstItem.variant !== "text") currentBlock.setVariant(firstItem.variant);
      if (firstItem.listKind !== null) currentBlock.setListKind(firstItem.listKind);
      const inlineNodes = $materializeInlines(firstItem.inlines);
      const childBlocks = firstItem.children.map($materializeBlock);
      $insertNodesBeforeFirstChildContainer(currentBlock, [...inlineNodes, ...childBlocks]);
      const restNodes = restItems.map($materializeBlock);
      insertFollowing(currentBlock, restNodes);
      const lastTarget = restNodes.length > 0
        ? $deepestLastBlock(restNodes[restNodes.length - 1]!)
        : childBlocks.length > 0
          ? $deepestLastBlock(childBlocks[childBlocks.length - 1]!)
          : currentBlock;
      $selectEndOfBlockInline(lastTarget);
      return true;
    }

    const materialized = blocks.map($materializeBlock);
    const hasExistingChildren = currentBlock.getChildren().some($isChildContainer);
    insertFollowing(currentBlock, materialized);
    if (!hasExistingChildren && !keepInsideFocused) {
      currentBlock.remove();
    }
    $selectEndOfBlockInline($deepestLastBlock(materialized[materialized.length - 1]!));
    return true;
  }

  const { atStart, trailing } = $splitBlockInlinesAtSelection(currentBlock);

  if (atStart && trailing.length > 0 && !keepInsideFocused) {
    // Re-attach original block content untouched and place pasted blocks right above it.
    $insertNodesBeforeFirstChildContainer(currentBlock, trailing);
    const materialized = blocks.map($materializeBlock);
    for (const node of materialized) {
      currentBlock.insertBefore(node);
    }
    $selectEndOfBlockInline($deepestLastBlock(materialized[materialized.length - 1]!));
    return true;
  }

  if (firstItem.kind === "block") {
    const inlineNodes = $materializeInlines(firstItem.inlines);
    const childBlocks = firstItem.children.map($materializeBlock);
    $insertNodesBeforeFirstChildContainer(currentBlock, inlineNodes);

    if (restItems.length === 0) {
      const lastInsertedInline = inlineNodes[inlineNodes.length - 1] ?? null;
      $insertNodesBeforeFirstChildContainer(currentBlock, trailing);
      if (childBlocks.length > 0) {
        $insertNodesBeforeFirstChildContainer(currentBlock, childBlocks);
        $selectEndOfBlockInline($deepestLastBlock(childBlocks[childBlocks.length - 1]!));
      } else if (lastInsertedInline && $isTextNode(lastInsertedInline)) {
        const len = lastInsertedInline.getTextContentSize();
        lastInsertedInline.select(len, len);
      } else if (lastInsertedInline && $isElementNode(lastInsertedInline)) {
        lastInsertedInline.selectEnd();
      } else {
        $selectEndOfBlockInline(currentBlock);
      }
      return true;
    }

    if (childBlocks.length > 0) {
      $insertNodesBeforeFirstChildContainer(currentBlock, childBlocks);
    }
    const restNodes = restItems.map($materializeBlock);
    insertFollowing(currentBlock, restNodes);

    const lastTop = restNodes[restNodes.length - 1]!;
    if (trailing.length > 0) {
      if ($isMegaBlockNode(lastTop)) {
        const lastInsertedInline = lastTop.getChildren().filter((n) => !$isChildContainer(n)).at(-1) ?? null;
        $insertNodesBeforeFirstChildContainer(lastTop, trailing);
        if (lastInsertedInline && $isTextNode(lastInsertedInline)) {
          const len = lastInsertedInline.getTextContentSize();
          lastInsertedInline.select(len, len);
        } else {
          $selectEndOfBlockInline(lastTop);
        }
      } else {
        const tailBlock = $createMegaBlock("text", generateBlockId());
        tailBlock.append(...trailing);
        lastTop.insertAfter(tailBlock);
        tailBlock.selectStart();
      }
    } else {
      $selectEndOfBlockInline($deepestLastBlock(lastTop));
    }
    return true;
  }

  const materialized = blocks.map($materializeBlock);
  insertFollowing(currentBlock, materialized);
  const lastNode = materialized[materialized.length - 1]!;
  if (trailing.length > 0) {
    const tailBlock = $createMegaBlock("text", generateBlockId());
    tailBlock.append(...trailing);
    lastNode.insertAfter(tailBlock);
    tailBlock.selectStart();
  } else {
    $selectEndOfBlockInline($deepestLastBlock(lastNode));
  }
  return true;
}

/**
 * Preserves Roam/outline structure on multi-line & HTML pastes and repairs
 * bare root-level ParagraphNode states produced by paste, collab sync, or
 * select-all delete without altering programmatic test fixtures.
 */
export function OutlinePastePlugin(): null {
  const [editor] = useLexicalComposerContext();
  useEffect(()=>registerOutlineClipboard(editor),[editor]);

  useEffect(() => {
    const unregisterRepair = editor.registerUpdateListener(({ editorState, tags }) => {
      const needsRepair = editorState.read(() => {
        const children = $getRoot().getChildren();
        if (children.length === 0) return false;
        const hasRootParagraph = children.some($isParagraphNode);
        if (!hasRootParagraph) return false;
        if (tags.has(PASTE_TAG) || tags.has(COLLABORATION_TAG)) return true;
        // Select-all + Backspace/Delete/Cut replaces the document with empty root paragraph(s).
        return children.every((child) => $isParagraphNode(child) && child.getChildrenSize() === 0);
      });
      if (!needsRepair) return;
      editor.update(() => {
        $promoteRootParagraphs();
      }, { discrete: true, tag: "root-paragraph-repair" });
    });

    const unregisterPaste = editor.registerCommand(
      PASTE_COMMAND,
      (event) => {
        if ($isEventFromEmbeddedInput(event)) return false;
        if (event.target instanceof Element && event.target.closest("input, textarea")) return false;
        if (!("clipboardData" in event) || !event.clipboardData) return false;
        const data = event.clipboardData;
        if ([...(data.files ?? [])].some((file) => file.type.startsWith("image/"))) return false;

        const namespace = (editor as LexicalEditor & { _config?: { namespace?: string } })._config?.namespace ?? "";
        if ($sameNamespaceLexical(data.getData("application/x-lexical-editor"), namespace)) return false;
        if ($isBlockedSelection()) return false;

        const html = data.getData("text/html") ?? "";
        const plain = data.getData("text/plain") || data.getData("text") || "";
        const blocks = parseClipboardOutline(html, plain);
        if (!blocks || blocks.length === 0) return false;

        const focusedBlockId =
          editor.getRootElement()?.closest<HTMLElement>('[data-mega-content="outliner"]')?.dataset.megaBlockFocus ?? null;

        event.preventDefault();
        $addUpdateTag(PASTE_TAG);
        return $insertPasteBlocks(blocks, focusedBlockId);
      },
      COMMAND_PRIORITY_LOW,
    );

    return () => {
      unregisterRepair();
      unregisterPaste();
    };
  }, [editor]);

  return null;
}
