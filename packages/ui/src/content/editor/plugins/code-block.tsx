"use client";

import { useEffect } from "react";
import {
  $addUpdateTag,
  $createLineBreakNode,
  $createRangeSelection,
  $createTextNode,
  $getSelection,
  $isElementNode,
  $isEventFromEmbeddedInput,
  $isLineBreakNode,
  $isNodeSelection,
  $isRangeSelection,
  $isTabNode,
  $isTextNode,
  $setSelection,
  COMMAND_PRIORITY_CRITICAL,
  COMMAND_PRIORITY_HIGH,
  COMMAND_PRIORITY_LOW,
  KEY_BACKSPACE_COMMAND,
  KEY_DOWN_COMMAND,
  KEY_ENTER_COMMAND,
  KEY_TAB_COMMAND,
  PASTE_COMMAND,
  PASTE_TAG,
  TextNode,
  type ElementNode,
  type LexicalEditor,
  type LexicalNode,
} from "lexical";
import {
  $createAutoLinkNode,
  $isAutoLinkNode,
  $isLinkNode,
  AutoLinkNode,
  TOGGLE_LINK_COMMAND,
  type LinkMatcher,
} from "@lexical/link";

type LinkMatcherResult = NonNullable<ReturnType<LinkMatcher>>;
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import {
  $createMegaBlock,
  $createMegaCodeBlock,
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
  const fresh = $createMegaBlock("text", code.getBlockId() || generateBlockId());
  code.replace(fresh);
  fresh.select(0, 0);
}

export function $insertCodeAtTrigger(block: MegaBlockNode, query: TextNode, language = "", fenceLength = 3): void {
  query.remove();
  const reuse = block.getChildrenSize() === 0 && block.getVariant() === "text" && !block.getListKind();
  const code = $createMegaCodeBlock(reuse ? block.getBlockId() : generateBlockId(), language);
  code.setFenceLength(fenceLength);
  if (reuse) block.replace(code);
  else block.insertAfter(code);
  code.select(0, 0);
}

function $convertFence(editor: LexicalEditor): boolean {
  const selection = $getSelection();
  if (!$isRangeSelection(selection) || !selection.isCollapsed() || editor.isComposing()) return false;
  const node = selection.anchor.getNode();
  if (!$isTextNode(node) || node.hasFormat("code") || selection.anchor.offset !== node.getTextContentSize()) return false;
  const match = /^(`{3,5})([\w+.#-]*)\s*$/.exec(node.getTextContent());
  if (!match) return false;
  const block = node.getParent();
  if (!$isMegaBlockNode(block) || block.getChildrenSize() !== 1 || block.getVariant() !== "text") return false;
  const focus = editor.getElementByKey(block.getKey())?.dataset.megaBlockFocus;
  if (focus === "target" || focus === "ancestor") return false;
  $insertCodeAtTrigger(block, node, match[2]?.toLowerCase(), match[1]!.length);
  return true;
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

function $syncDomSelection(editor: LexicalEditor): void {
  const root = editor.getRootElement();
  const dom = root?.ownerDocument.getSelection();
  if (!root || !dom || dom.rangeCount === 0) return;
  const range = dom.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return;
  const selection = $getSelection();
  if ($isRangeSelection(selection)) {
    selection.applyDOMRange(range);
  } else {
    const next = $createRangeSelection();
    next.applyDOMRange(range);
    $setSelection(next);
  }
}

function $pasteIsCode(): boolean {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) return false;
  const anchor = selection.anchor.getNode();
  const focus = selection.focus.getNode();
  if ($megaCodeBlockFromNode(anchor) || $megaCodeBlockFromNode(focus)) return true;
  if ($isTextNode(anchor) && anchor.hasFormat("code")) return true;
  return selection.getNodes().some((item) => $megaCodeBlockFromNode(item) !== null || ($isTextNode(item) && item.hasFormat("code")));
}

function $sameNamespaceLexical(raw: string, namespace: string): boolean {
  if (!raw) return false;
  try {
    const parsed = JSON.parse(raw) as { namespace?: string };
    return parsed.namespace === namespace;
  } catch {
    return false;
  }
}

const AUTO_LINK_SEPARATOR = /[.,;\s]/;

function isLinkableText(node: LexicalNode | null): node is TextNode {
  return $isTextNode(node) && node.isSimpleText() && !node.hasFormat("code");
}

function findFirstLinkMatch(text: string, matchers: readonly LinkMatcher[]): LinkMatcherResult | null {
  for (const matcher of matchers) {
    const match = matcher(text);
    if (match) return match;
  }
  return null;
}

function startsWithSeparator(text: string): boolean {
  return text.length > 0 && AUTO_LINK_SEPARATOR.test(text[0]!);
}

function endsWithSeparator(text: string): boolean {
  return text.length > 0 && AUTO_LINK_SEPARATOR.test(text[text.length - 1]!);
}

function startsWithTld(text: string, isEmail: boolean): boolean {
  return isEmail ? /^\.[a-zA-Z]{2,}/.test(text) : /^\.[a-zA-Z0-9]{1,}/.test(text);
}

function $isPreviousBoundaryValid(node: LexicalNode): boolean {
  let previous = node.getPreviousSibling();
  if ($isElementNode(previous)) previous = previous.getLastDescendant();
  return previous === null || $isLineBreakNode(previous) || ($isTextNode(previous) && endsWithSeparator(previous.getTextContent()));
}

function $isNextBoundaryValid(node: LexicalNode): boolean {
  let next = node.getNextSibling();
  if ($isElementNode(next)) next = next.getFirstDescendant();
  return next === null || $isLineBreakNode(next) || ($isTextNode(next) && startsWithSeparator(next.getTextContent()));
}

function $unwrapElement(node: ElementNode): void {
  const children = node.getChildren();
  for (let index = children.length - 1; index >= 0; index -= 1) {
    node.insertAfter(children[index]!);
  }
  node.remove();
}

function $collectLinkableTextNodes(start: TextNode): TextNode[] {
  const nodes = [start];
  let next = start.getNextSibling();
  while (isLinkableText(next)) {
    nodes.push(next);
    if (/\s/.test(next.getTextContent())) break;
    next = next.getNextSibling();
  }
  return nodes;
}

function $extractMatchingLinkNodes(
  nodes: readonly TextNode[],
  startIndex: number,
  endIndex: number,
): [number, TextNode[], TextNode[]] {
  let matchingOffset = 0;
  const matching: TextNode[] = [];
  const after: TextNode[] = [];
  let offset = 0;
  for (const node of nodes) {
    const length = node.getTextContentSize();
    const nodeStart = offset;
    const nodeEnd = offset + length;
    if (nodeEnd <= startIndex) matchingOffset += length;
    else if (nodeStart >= endIndex) after.push(node);
    else matching.push(node);
    offset += length;
  }
  return [matchingOffset, matching, after];
}

function $createAutoLinkFromNodes(
  nodes: readonly TextNode[],
  startIndex: number,
  endIndex: number,
  match: LinkMatcherResult,
): TextNode | undefined {
  const linkNode = $createAutoLinkNode(match.url, match.attributes);
  if (nodes.length === 1) {
    let remaining: TextNode | undefined = nodes[0]!;
    let linkText: TextNode;
    if (startIndex === 0) {
      [linkText, remaining] = remaining.splitText(endIndex) as [TextNode, TextNode | undefined];
    } else {
      [, linkText, remaining] = remaining.splitText(startIndex, endIndex) as [TextNode, TextNode, TextNode | undefined];
    }
    const textNode = $createTextNode(match.text);
    textNode.setFormat(linkText.getFormat());
    textNode.setDetail(linkText.getDetail());
    textNode.setStyle(linkText.getStyle());
    linkNode.append(textNode);
    linkText.replace(linkNode);
    return remaining;
  }
  const firstTextNode = nodes[0]!;
  let offset = firstTextNode.getTextContentSize();
  const firstLinkTextNode = startIndex === 0 ? firstTextNode : firstTextNode.splitText(startIndex)[1]!;
  const linkNodes: TextNode[] = [];
  let remainingTextNode: TextNode | undefined;
  for (let index = 1; index < nodes.length; index += 1) {
    const current = nodes[index]!;
    const length = current.getTextContentSize();
    const currentStart = offset;
    const currentEnd = offset + length;
    if (currentStart < endIndex) {
      if (currentEnd <= endIndex) {
        linkNodes.push(current);
      } else {
        const [matchedPart, tailPart] = current.splitText(endIndex - currentStart);
        if (matchedPart) linkNodes.push(matchedPart);
        remainingTextNode = tailPart;
      }
    }
    offset += length;
  }
  const selection = $getSelection();
  const selectedTextNode = selection ? selection.getNodes().find($isTextNode) : undefined;
  const textNode = $createTextNode(firstLinkTextNode.getTextContent());
  textNode.setFormat(firstLinkTextNode.getFormat());
  textNode.setDetail(firstLinkTextNode.getDetail());
  textNode.setStyle(firstLinkTextNode.getStyle());
  linkNode.append(textNode, ...linkNodes);
  if (selectedTextNode && selectedTextNode === firstLinkTextNode) {
    if ($isRangeSelection(selection)) textNode.select(selection.anchor.offset, selection.focus.offset);
    else if ($isNodeSelection(selection)) textNode.select(0, textNode.getTextContentSize());
  }
  firstLinkTextNode.replace(linkNode);
  return remainingTextNode;
}

function $handleDocumentLinkCreation(nodes: readonly TextNode[], matchers: readonly LinkMatcher[]): void {
  for (const node of nodes) {
    const parent = node.getParent();
    if ($isAutoLinkNode(parent) && !parent.getIsUnlinked()) return;
  }
  let currentNodes = [...nodes];
  const initialText = currentNodes.map((node) => node.getTextContent()).join("");
  let text = initialText;
  let match: LinkMatcherResult | null;
  let invalidMatchEnd = 0;
  while ((match = findFirstLinkMatch(text, matchers)) !== null) {
    const start = invalidMatchEnd + match.index;
    const end = start + match.length;
    const beforeValid = start > 0 ? AUTO_LINK_SEPARATOR.test(initialText[start - 1]!) : $isPreviousBoundaryValid(currentNodes[0]!);
    const afterValid = end < initialText.length ? AUTO_LINK_SEPARATOR.test(initialText[end]!) : $isNextBoundaryValid(currentNodes[currentNodes.length - 1]!);
    if (beforeValid && afterValid) {
      const [matchingOffset, matchingNodes, afterNodes] = $extractMatchingLinkNodes(currentNodes, start, end);
      const alreadyLinked = matchingNodes.some((node) => {
        const parent = node.getParent();
        return $isAutoLinkNode(parent) && !parent.getIsUnlinked();
      });
      if (alreadyLinked) {
        invalidMatchEnd += match.index + match.length;
        text = text.substring(match.index + match.length);
        continue;
      }
      const remaining = $createAutoLinkFromNodes(matchingNodes, start - matchingOffset, end - matchingOffset, match);
      currentNodes = remaining ? [remaining, ...afterNodes] : afterNodes;
      invalidMatchEnd = 0;
    } else {
      invalidMatchEnd += match.index + match.length;
    }
    text = text.substring(match.index + match.length);
  }
}

function $handleDocumentLinkEdit(linkNode: AutoLinkNode, matchers: readonly LinkMatcher[]): void {
  if ($megaCodeBlockFromNode(linkNode)) {
    $unwrapElement(linkNode);
    return;
  }
  for (const child of linkNode.getChildren()) {
    if (!isLinkableText(child)) {
      $unwrapElement(linkNode);
      return;
    }
  }
  const text = linkNode.getTextContent();
  const match = findFirstLinkMatch(text, matchers);
  if (match === null || match.text !== text || !$isPreviousBoundaryValid(linkNode) || !$isNextBoundaryValid(linkNode)) {
    $unwrapElement(linkNode);
    return;
  }
  if (linkNode.getURL() !== match.url) linkNode.setURL(match.url);
  if (match.attributes) {
    if (linkNode.getRel() !== match.attributes.rel) linkNode.setRel(match.attributes.rel || null);
    if (linkNode.getTarget() !== match.attributes.target) linkNode.setTarget(match.attributes.target || null);
    if (linkNode.getTitle() !== match.attributes.title) linkNode.setTitle(match.attributes.title || null);
  }
}

function $handleDocumentBadNeighbors(textNode: TextNode, matchers: readonly LinkMatcher[]): void {
  const parent = textNode.getParent();
  if ($isAutoLinkNode(parent) && !parent.getIsUnlinked()) return;
  const previousSibling = textNode.getPreviousSibling();
  const nextSibling = textNode.getNextSibling();
  const text = textNode.getTextContent();
  if ($isAutoLinkNode(previousSibling) && !previousSibling.getIsUnlinked()) {
    if (previousSibling.is(textNode.getPreviousSibling()) && parent === previousSibling.getParent()) {
      if (!startsWithSeparator(text)) {
        $unwrapElement(previousSibling);
        return;
      }
      if (!textNode.hasFormat("code") && textNode.isSimpleText() && startsWithTld(text, previousSibling.isEmailURI())) {
        const combined = previousSibling.getTextContent() + text;
        const match = findFirstLinkMatch(combined, matchers);
        if (match !== null && match.text === combined) {
          previousSibling.append(textNode);
          $handleDocumentLinkEdit(previousSibling, matchers);
        }
      }
    }
  }
  if ($isAutoLinkNode(nextSibling) && !nextSibling.getIsUnlinked() && !endsWithSeparator(text)) {
    if (nextSibling.is(textNode.getNextSibling()) && parent === nextSibling.getParent()) {
      $unwrapElement(nextSibling);
    }
  }
}

/** Package-internal. Document auto-links that exclude code blocks and inline code text. */
export function DocumentAutoLinkPlugin({ matchers }: { matchers: readonly LinkMatcher[] }): null {
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    const unregisterText = editor.registerNodeTransform(TextNode, (textNode) => {
      const parent = textNode.getParent();
      if (!parent) return;
      if ($isAutoLinkNode(parent)) {
        $handleDocumentLinkEdit(parent, matchers);
        return;
      }
      if ($isLinkNode(parent) || $megaCodeBlockFromNode(parent)) return;
      const previous = textNode.getPreviousSibling();
      if (isLinkableText(textNode) && (startsWithSeparator(textNode.getTextContent()) || !$isAutoLinkNode(previous))) {
        $handleDocumentLinkCreation($collectLinkableTextNodes(textNode), matchers);
      }
      $handleDocumentBadNeighbors(textNode, matchers);
    });
    const unregisterAutoLink = editor.registerNodeTransform(AutoLinkNode, (linkNode) => {
      if ($megaCodeBlockFromNode(linkNode) || linkNode.getChildren().some((child) => !isLinkableText(child))) {
        $unwrapElement(linkNode);
      }
    });
    const unregisterToggle = editor.registerCommand(
      TOGGLE_LINK_COMMAND,
      (payload) => {
        const selection = $getSelection();
        if (payload !== null || !$isRangeSelection(selection)) return false;
        for (const node of selection.extract()) {
          const parent = node.getParent();
          if ($isAutoLinkNode(parent)) {
            parent.setIsUnlinked(!parent.getIsUnlinked());
            parent.markDirty();
          }
        }
        return false;
      },
      COMMAND_PRIORITY_LOW,
    );
    return () => {
      unregisterText();
      unregisterAutoLink();
      unregisterToggle();
    };
  }, [editor, matchers]);
  return null;
}

/** Document-preset keys inside a code block. Not mounted for comment or chat. */
export function CodeBlockKeyPlugin(): null {
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    const closeInline = editor.registerCommand(
      KEY_DOWN_COMMAND,
      (event) => {
        if (event.key !== "`" || editor.isComposing() || event.metaKey || event.ctrlKey || event.altKey) return false;
        const selection = $getSelection();
        if (!$isRangeSelection(selection) || !selection.isCollapsed() || !selection.hasFormat("code")) return false;
        const node = selection.anchor.getNode();
        if (!$isTextNode(node) || $megaCodeBlockFromNode(node) || selection.anchor.offset !== node.getTextContentSize()) return false;
        selection.toggleFormat("code");
        event.preventDefault();
        return true;
      },
      COMMAND_PRIORITY_HIGH,
    );
    const enter = editor.registerCommand(
      KEY_ENTER_COMMAND,
      (event) => {
        const code = $codeFromSelection();
        if (!code) {
          if (event?.metaKey || event?.ctrlKey || event?.shiftKey || !$convertFence(editor)) return false;
          event?.preventDefault();
          return true;
        }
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
    const paste = editor.registerCommand(
      PASTE_COMMAND,
      (event) => {
        if ($isEventFromEmbeddedInput(event) || (event.target instanceof Element && event.target.closest("input, textarea"))) return false;
        if (!("clipboardData" in event) || !event.clipboardData) return false;
        $syncDomSelection(editor);
        if (!$pasteIsCode()) return false;
        const data = event.clipboardData;
        if ((data.files?.length ?? 0) > 0) return false;
        const plain = data.getData("text/plain") || data.getData("text");
        const html = data.getData("text/html");
        const lexical = data.getData("application/x-lexical-editor");
        const namespace = (editor as LexicalEditor & { _config?: { namespace?: string } })._config?.namespace ?? "";
        if (!plain && (html || $sameNamespaceLexical(lexical, namespace))) {
          event.preventDefault();
          return true;
        }
        if (!plain) return false;
        const selection = $getSelection();
        if (!$isRangeSelection(selection)) return false;
        $addUpdateTag(PASTE_TAG);
        if ($megaCodeBlockFromNode(selection.anchor.getNode()) || $megaCodeBlockFromNode(selection.focus.getNode())) {
          selection.insertRawText(plain);
        } else {
          const anchor = selection.anchor.getNode();
          const codeNode =
            ($isTextNode(anchor) && anchor.hasFormat("code") ? anchor : null) ??
            selection.getNodes().find((item): item is TextNode => $isTextNode(item) && item.hasFormat("code")) ??
            null;
          if (codeNode && !selection.hasFormat("code")) {
            selection.setFormat(codeNode.getFormat());
          }
          selection.insertText(plain);
        }
        event.preventDefault();
        return true;
      },
      COMMAND_PRIORITY_CRITICAL,
    );
    return () => {
      closeInline();
      enter();
      tab();
      backspace();
      paste();
    };
  }, [editor]);
  return null;
}
