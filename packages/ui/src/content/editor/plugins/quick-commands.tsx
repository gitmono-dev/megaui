// megaui-only (FIX-RO-03): a deliberately small Roam-style `/` menu. It
// starts the three reference triggers rather than duplicating their searches.
"use client";

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { createPortal } from "react-dom";
import {
  $createTextNode,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isLineBreakNode,
  $isParagraphNode,
  $isRangeSelection,
  $isRootNode,
  $isTextNode,
  COMMAND_PRIORITY_CRITICAL,
  COMMAND_PRIORITY_HIGH,
  KEY_ARROW_DOWN_COMMAND,
  KEY_ARROW_UP_COMMAND,
  KEY_ENTER_COMMAND,
  type LexicalEditor,
  type LexicalNode,
  type TextNode,
} from "lexical";
import { autoLinkEmailMatcher, autoLinkUrlMatcher } from "@lexical/link";
import { LexicalTypeaheadMenuPlugin, MenuOption } from "@lexical/react/LexicalTypeaheadMenuPlugin";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { $createMegaBlock, $createMegaHrBlock, $createRoamTable, $isMegaBlockNode, $isMegaCodeBlockNode, $isMegaTableBlockNode, $isRoamMacroNode, generateBlockId, parseRoamImageSource, type MegaBlockNode, type MegaBlockVariant } from "@megaui/content";
import { BLOCK_ID_SOURCE } from "@megaui/core";
import { OPEN_IMAGE_DIALOG_COMMAND } from "./image-command";
import { requestNewTableFocus } from "./outline-table";
import { parseRoamEmbedInput } from "./block-embed-paste";
import { codeLanguages } from "../code-languages";
import { $insertCodeAtTrigger, $megaCodeBlockFromNode } from "./code-block";

export interface QuickCommandsPluginLabels {
  ariaLabel: string;
  previousCommand?: string;
  nextCommand?: string;
  blockReference: string;
  pageReference: string;
  tagPage: string;
  todo: string;
  table: string;
  image: string;
  heading1?: string;
  heading2?: string;
  heading3?: string;
  quote?: string;
  divider?: string;
  code?: string;
  codeInline?: string;
  codeMarkdown?: string;
  extended?:Record<ExtendedAction,string>;
}

type ExtendedAction =
  | "date"
  | "tomorrow"
  | "yesterday"
  | "time"
  | "alias"
  | "embed"
  | "calc"
  | "query"
  | "template"
  | "timer"
  | "pomo"
  | "word-count"
  | "character-count"
  | "callout"
  | "steps"
  | "timeline"
  | "whiteboard"
  | "mermaid"
  | "kanban"
  | "diagram"
  | "math";
type QuickCommandAction =
  | ExtendedAction
  | "todo"
  | "table"
  | "image"
  | "page-reference"
  | "block-reference"
  | "tag-page"
  | "heading1"
  | "heading2"
  | "heading3"
  | "quote"
  | "divider"
  | "code";

interface QuickCommandDefinition {
  readonly action: QuickCommandAction;
  readonly label: string;
  readonly shortcut: string;
  readonly language?: string;
  readonly inline?: boolean;
}

interface QuickCommandMenuProps {
  query: string;
  labels: QuickCommandsPluginLabels;
  options: readonly QuickCommandOption[];
  selectedIndex: number;
  onHighlight(index: number): void;
  onSelectOptionReady(selectOptionAndCleanUp: ((option: QuickCommandOption) => void) | null): void;
  selectOptionAndCleanUp(option: QuickCommandOption): void;
  setHighlightedIndex(index: number): void;
}

class QuickCommandOption extends MenuOption {
  readonly definition: QuickCommandDefinition;

  constructor(definition: QuickCommandDefinition) {
    super(definition.action === "code" ? definition.label : definition.action);
    this.definition = definition;
  }
}

const TRIGGER_PATTERN = /(?:^|\s)\/([^\s]{0,40})$/;

const VISIBLE_COMMANDS = 6;

// Lexical checks space inside the editor, which is often just one line in a composer.
function useCommandPlacement(query: string, count: number) {
  const panelRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const panel = panelRef.current;
    const selection = window.getSelection();
    if (!panel || !selection?.rangeCount) return;
    const range = selection.getRangeAt(0).cloneRange();
    if (range.startContainer.nodeType === Node.TEXT_NODE) {
      range.setStart(range.startContainer, Math.max(0, range.startOffset - query.length - 1));
    }
    const viewport = window.visualViewport;
    const place = (event?: Event) => {
      if (event?.target instanceof Node && panel.contains(event.target)) return;
      const margin = 8;
      const gap = 4;
      const rect = range.getBoundingClientRect();
      const left = (viewport?.offsetLeft ?? 0) + margin;
      const top = (viewport?.offsetTop ?? 0) + margin;
      const width = (viewport?.width ?? window.innerWidth) - 2 * margin;
      const bottom = top + (viewport?.height ?? window.innerHeight) - 2 * margin;
      const below = bottom - rect.bottom - gap;
      const above = rect.top - gap - top;
      panel.style.maxWidth = Math.max(0, width) + "px";
      panel.style.maxHeight = "";
      const upwards = below < panel.offsetHeight && above > below;
      panel.dataset.placement = upwards ? "above" : "below";
      panel.style.maxHeight = Math.max(0, upwards ? above : below) + "px";
      panel.style.left = Math.max(left, Math.min(rect.left, left + width - panel.offsetWidth)) + "px";
      panel.style.top = (upwards ? rect.top - gap - panel.offsetHeight : rect.bottom + gap) + "px";
    };
    place();
    const observer = new ResizeObserver(() => place());
    observer.observe(panel);
    window.addEventListener("resize", place);
    document.addEventListener("scroll", place, true);
    viewport?.addEventListener("resize", place);
    viewport?.addEventListener("scroll", place);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
      document.removeEventListener("scroll", place, true);
      viewport?.removeEventListener("resize", place);
      viewport?.removeEventListener("scroll", place);
    };
  }, [query, count]);
  return panelRef;
}

function QuickCommandMenu({
  query,
  labels,
  options,
  selectedIndex,
  onHighlight,
  onSelectOptionReady,
  selectOptionAndCleanUp,
  setHighlightedIndex,
}: QuickCommandMenuProps) {
  useEffect(() => {
    onSelectOptionReady(selectOptionAndCleanUp);
    return () => onSelectOptionReady(null);
  }, [onSelectOptionReady, selectOptionAndCleanUp]);

  const panelRef = useCommandPlacement(query, options.length);
  const move = (step: number) => {
    const index = (selectedIndex + step + options.length) % options.length;
    onHighlight(index);
    setHighlightedIndex(index);
  };

  return (
    <div ref={panelRef} data-mega-content="quick-command-panel">
      <ul
        aria-label={labels.ariaLabel}
        data-mega-content="quick-command-menu"
        data-mega-typeahead="open"
        role="listbox"
        style={{ maxHeight: "calc(" + VISIBLE_COMMANDS + " * var(--mega-density-row-height))" }}
      >
        {options.map((option, index) => (
          <li
            aria-label={option.definition.label}
            aria-selected={selectedIndex === index}
            data-mega-content="quick-command-option"
            id={`typeahead-item-${index}`}
            key={option.key}
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              event.preventDefault();
              onHighlight(index);
              setHighlightedIndex(index);
              selectOptionAndCleanUp(option);
            }}
            onPointerMove={(event) => {
              if (event.movementX === 0 && event.movementY === 0) return;
              onHighlight(index);
              setHighlightedIndex(index);
            }}
            ref={option.setRefElement}
            role="option"
          >
            <span data-mega-content="quick-command-label">{option.definition.label}</span>
            <span aria-hidden="true" data-mega-content="quick-command-shortcut">
              {option.definition.shortcut}
            </span>
          </li>
        ))}
      </ul>
      {options.length > VISIBLE_COMMANDS && (
        <div data-mega-content="quick-command-navigation" onMouseDown={(event) => event.preventDefault()}>
          <span>{selectedIndex + 1} / {options.length}</span>
          <button type="button" tabIndex={-1} aria-label={labels.previousCommand} onClick={() => move(-1)}>
            <ChevronUp size={16} aria-hidden="true" />
          </button>
          <button type="button" tabIndex={-1} aria-label={labels.nextCommand} onClick={() => move(1)}>
            <ChevronDown size={16} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}

function owningMegaBlock(node: LexicalNode): MegaBlockNode | null {
  let current: LexicalNode | null = node;
  while (current) {
    if ($isMegaBlockNode(current)) return current;
    if ($isParagraphNode(current) && $isRootNode(current.getParent())) {
      const block = $createMegaBlock("text", generateBlockId());
      block.append(...current.getChildren());
      current.replace(block);
      return block;
    }
    current = current.getParent();
  }
  return null;
}

const COMPLETED_WIKILINK = /^\[\[([^\]]{1,80})\]\]$/;
const EXACT_BLOCK_REF = new RegExp(`^\\(\\(${BLOCK_ID_SOURCE}\\)\\)$`);
const BLOCK_REF = new RegExp(`\\(\\(${BLOCK_ID_SOURCE}\\)\\)`);
const AUTOLINK_SEPARATOR = /[.,;\s]/;

function variantForAction(action: QuickCommandAction): Extract<MegaBlockVariant, "h1" | "h2" | "h3" | "quote"> | null {
  switch (action) {
    case "heading1":
      return "h1";
    case "heading2":
      return "h2";
    case "heading3":
      return "h3";
    case "quote":
      return "quote";
    default:
      return null;
  }
}

function $variantAnchorAllowed(node: LexicalNode): boolean {
  let current: LexicalNode | null = node;
  while (current) {
    if ($isMegaCodeBlockNode(current) || $isMegaTableBlockNode(current)) return false;
    if ($isMegaBlockNode(current)) return true;
    if ($isParagraphNode(current) && $isRootNode(current.getParent())) return true;
    current = current.getParent();
  }
  return false;
}

function $textsWouldMerge(left: TextNode, right: TextNode): boolean {
  return left.isSimpleText() && right.isSimpleText()
    && !left.isUnmergeable() && !right.isUnmergeable()
    && left.getMode() === right.getMode()
    && left.getFormat() === right.getFormat()
    && left.getStyle() === right.getStyle();
}

function $separatorBoundary(node: LexicalNode | null, edge: "start" | "end"): boolean {
  if (node === null || $isLineBreakNode(node)) return true;
  if ($isTextNode(node)) {
    const text = node.getTextContent();
    const character = edge === "end" ? text.slice(-1) : text.slice(0, 1);
    return character.length > 0 && AUTOLINK_SEPARATOR.test(character);
  }
  if ($isElementNode(node)) {
    const descendant = edge === "end" ? node.getLastDescendant() : node.getFirstDescendant();
    return descendant === null || $separatorBoundary(descendant, edge);
  }
  return false;
}

function $autolinkSpan(text: string): { index: number; length: number } | null {
  const url = autoLinkUrlMatcher(text);
  const email = autoLinkEmailMatcher(text);
  const match = url === null ? email : email === null || url.index <= email.index ? url : email;
  return match === null ? null : { index: match.index, length: match.length };
}

function $exactConvertedText(text: string): boolean {
  return COMPLETED_WIKILINK.test(text) || parseRoamEmbedInput(text) !== null || EXACT_BLOCK_REF.test(text);
}

/** True when deleting the query would leave a wikilink, embed, block ref, or a newly bounded autolink. */
function $removalWouldConvert(query: TextNode): boolean {
  const previous = query.getPreviousSibling();
  const next = query.getNextSibling();
  const previousText = $isTextNode(previous) ? previous : null;
  const nextText = $isTextNode(next) ? next : null;
  if (previousText && nextText && $textsWouldMerge(previousText, nextText)) {
    const left = previousText.getTextContent();
    const merged = left + nextText.getTextContent();
    if ($exactConvertedText(merged)) return true;
    const blockRef = BLOCK_REF.exec(merged);
    if (blockRef && blockRef.index < left.length && blockRef.index + blockRef[0].length > left.length) return true;
    const link = $autolinkSpan(merged);
    if (link && link.index < left.length && link.index + link.length > left.length) {
      const before = link.index > 0 ? AUTOLINK_SEPARATOR.test(merged[link.index - 1] ?? "") : $separatorBoundary(previousText.getPreviousSibling(), "end");
      const end = link.index + link.length;
      const after = end < merged.length ? AUTOLINK_SEPARATOR.test(merged[end] ?? "") : $separatorBoundary(nextText.getNextSibling(), "start");
      if (before && after) return true;
    }
  }
  if (nextText?.isSimpleText()) {
    const text = nextText.getTextContent();
    if ($exactConvertedText(text)) return true;
    const link = $autolinkSpan(text);
    const queryBlocksBoundary = !AUTOLINK_SEPARATOR.test(query.getTextContent().slice(-1));
    if (link && link.index === 0 && queryBlocksBoundary && $separatorBoundary(previous, "end")) {
      const end = link.length;
      const after = end === text.length || AUTOLINK_SEPARATOR.test(text[end] ?? "") || $separatorBoundary(nextText.getNextSibling(), "start");
      if (after) return true;
    }
  }
  if (previousText?.isSimpleText() && $exactConvertedText(previousText.getTextContent())) return true;
  return false;
}

function $promoteRootParagraphs(): void {
  for (const child of $getRoot().getChildren()) {
    if (!$isParagraphNode(child)) continue;
    const block = $createMegaBlock("text", generateBlockId());
    block.append(...child.getChildren());
    child.replace(block);
  }
}

function $nearestMegaBlock(node: LexicalNode): MegaBlockNode | null {
  let current: LexicalNode | null = node;
  while (current) {
    if ($isMegaBlockNode(current)) return current;
    current = current.getParent();
  }
  return null;
}

function $removeStatusMacros(block: MegaBlockNode): void {
  for (const child of block.getChildren()) {
    if (!$isRoamMacroNode(child)) continue;
    const macro = child.getMacro();
    if (macro === "{{[[TODO]]}}" || macro === "{{[[DONE]]}}") child.remove();
  }
}

function $placeCaretAtQuery(block: MegaBlockNode, query: TextNode): void {
  const previous = query.getPreviousSibling();
  const next = query.getNextSibling();
  if ($isTextNode(previous)) {
    const offset = previous.getTextContentSize();
    query.remove();
    previous.select(offset, offset);
    return;
  }
  if ($isTextNode(next)) {
    query.remove();
    next.select(0, 0);
    return;
  }
  const index = query.getIndexWithinParent();
  query.remove();
  block.select(index, index);
}

function applyBlockVariant(node: TextNode, variant: Extract<MegaBlockVariant, "h1" | "h2" | "h3" | "quote">): boolean {
  if (!$variantAnchorAllowed(node) || $removalWouldConvert(node)) return false;
  $promoteRootParagraphs();
  const block = $nearestMegaBlock(node);
  if (!block) return false;
  $removeStatusMacros(block);
  $placeCaretAtQuery(block, node);
  block.setVariant(variant);
  return true;
}

const ROAM_STATUS_PREFIX = /^\{\{\[\[(?:TODO|DONE)\]\]\}\}(?: ?)/;

function $textTriggersRoam(text: string): boolean {
  return parseRoamImageSource(text.trim()) !== null || text === "{{[[table]]}}" || ROAM_STATUS_PREFIX.test(text);
}

function $remainderTriggersRoam(query: TextNode): boolean {
  const nearest = $nearestMegaBlock(query);
  const parent = query.getParent();
  const owner = nearest ?? ($isParagraphNode(parent) && $isRootNode(parent.getParent()) ? parent : null);
  if (!owner) return false;
  if ($isMegaBlockNode(owner) && (owner.getVariant() !== "text" || owner.getTableSource())) return false;
  const children = owner.getChildren();
  const index = children.indexOf(query);
  if (index < 0) return false;
  const previous = children[index - 1];
  const next = children[index + 1];
  const remaining = children.filter((child) => child !== query);
  const first = remaining[0];
  const start = $isTextNode(previous) && $isTextNode(next) && $textsWouldMerge(previous, next) && first === previous
    ? previous.getTextContent() + next.getTextContent()
    : $isTextNode(first) ? first.getTextContent() : null;
  return start !== null && $textTriggersRoam(start);
}

function $isLandableTextBlock(node: LexicalNode | null): node is MegaBlockNode {
  return $isMegaBlockNode(node) && node.getVariant() === "text" && !node.getTableSource();
}

function $selectOwnTextStart(block: MegaBlockNode): void {
  const first = block.getFirstChild();
  if ($isTextNode(first)) {
    first.select(0, 0);
    return;
  }
  block.select(0, 0);
}

function applyDivider(query: TextNode): boolean {
  if (!$variantAnchorAllowed(query) || $removalWouldConvert(query) || $remainderTriggersRoam(query)) return false;
  $promoteRootParagraphs();
  const block = $nearestMegaBlock(query);
  if (!block) return false;
  query.remove();
  const hr = $createMegaHrBlock(generateBlockId());
  block.insertAfter(hr);
  const next = hr.getNextSibling();
  if ($isLandableTextBlock(next)) {
    $selectOwnTextStart(next);
    return true;
  }
  const fresh = $createMegaBlock("text", generateBlockId());
  hr.insertAfter(fresh);
  fresh.select(0, 0);
  return true;
}

function applyCodeBlock(query: TextNode, command: QuickCommandDefinition): boolean {
  if (!$variantAnchorAllowed(query)) return false;
  $promoteRootParagraphs();
  const block = $nearestMegaBlock(query);
  if (!block) return false;
  if (command.inline) {
    query.selectStart();
    query.remove();
    const selection = $getSelection();
    if ($isRangeSelection(selection) && !selection.hasFormat("code")) selection.toggleFormat("code");
  } else {
    $insertCodeAtTrigger(block, query, command.language, command.shortcut?.length);
  }
  return true;
}

function dividerVisible(editor: LexicalEditor): boolean {
  const root = editor.getRootElement();
  if (!root) return true;
  const outliner = root.closest<HTMLElement>('[data-mega-content="outliner"]');
  if (!outliner?.hasAttribute("data-mega-block-focus")) return true;
  let blockId: string | null = null;
  editor.getEditorState().read(() => {
    const selection = $getSelection();
    if (!$isRangeSelection(selection)) return;
    blockId = $nearestMegaBlock(selection.anchor.getNode())?.getBlockId() ?? null;
  });
  if (!blockId) return false;
  const block = [...root.querySelectorAll<HTMLElement>("[data-mega-block][data-block-id]")].find((element) => element.dataset.blockId === blockId);
  return block?.dataset.megaBlockFocus === "descendant";
}

function triggerForAction(action: QuickCommandAction): string | null {
  switch (action) {
    case "date":
    case "tomorrow":
    case "yesterday": {
      const now = new Date();
      now.setDate(now.getDate() + (action === "tomorrow" ? 1 : action === "yesterday" ? -1 : 0));
      return (
        "[[" +
        [
          now.getFullYear(),
          String(now.getMonth() + 1).padStart(2, "0"),
          String(now.getDate()).padStart(2, "0"),
        ].join("-") +
        "]]"
      );
    }
    case "time":
      return new Date().toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      });
    case "alias":
      return "[[";
    case "embed":
      return "{{";
    case "calc":
      return "{{calc: ";
    case "query":
      return "{{query: ";
    case "timer":
      return "{{timer}}";
    case "pomo":
      return "{{POMO: 25}}";
    case "math":
      return "$$";
    case "word-count":
    case "character-count":
    case "steps":
    case "timeline":
    case "whiteboard":
    case "kanban":
      return "{{" + action + "}}";
    case "mermaid":
    case "diagram":
    case "callout":
      return "{{" + action + ": ";
    case "template":
      return ";;";
    case "page-reference":
      return "[[";
    case "block-reference":
      return "((";
    case "tag-page":
      return "#";
    case "todo":
    case "table":
    case "image":
    case "heading1":
    case "heading2":
    case "heading3":
    case "quote":
    case "divider":
    case "code":
      return null;
    default: {
      const _exhaustive: never = action;
      return _exhaustive;
    }
  }
}

function $inDocumentCodeBlock(editor: LexicalEditor): boolean {
  if (editor.getRootElement()?.closest("[data-mega-content-preset]")?.getAttribute("data-mega-content-preset") !== "document") {
    return false;
  }
  const selection = $getSelection();
  return (
    $isRangeSelection(selection) &&
    ($megaCodeBlockFromNode(selection.anchor.getNode()) !== null ||
      $megaCodeBlockFromNode(selection.focus.getNode()) !== null)
  );
}

/** Roam-like `/` commands for TODO and the three reference entry points. */
export function QuickCommandsPlugin({ labels }: { labels: QuickCommandsPluginLabels }) {
  const [editor] = useLexicalComposerContext();
  const [query, setQuery] = useState<string | null>(null);
  const queryRef = useRef<string | null>(null);
  const [keyboardSelectedIndex, setKeyboardSelectedIndex] = useState(0);
  const keyboardSelectedIndexRef = useRef(0);
  const selectOptionAndCleanUpRef = useRef<((option: QuickCommandOption) => void) | null>(null);

  const clearMenuState = useCallback(() => {
    queryRef.current = null;
    selectOptionAndCleanUpRef.current = null;
    setQuery(null);
  }, []);

  useEffect(
    () =>
      editor.registerUpdateListener(({ editorState }) => {
        if (editor.isComposing() || queryRef.current === null) return;
        const inCode = editorState.read(() => $inDocumentCodeBlock(editor));
        if (inCode) clearMenuState();
      }),
    [clearMenuState, editor],
  );

  const offerSiblingBlock = (Boolean(labels.divider) || Boolean(labels.code)) && dividerVisible(editor);
  const offerDivider = Boolean(labels.divider) && offerSiblingBlock;
  const offerCode = Boolean(labels.code) && offerSiblingBlock;
  const definitions = useMemo<readonly QuickCommandDefinition[]>(() => {
    const commands: QuickCommandDefinition[] = [
      { action: "todo", label: labels.todo, shortcut: "⌘↵" },
      { action: "table", label: labels.table, shortcut: "2 × 2" },
      { action: "image", label: labels.image, shortcut: "↥" },
      { action: "page-reference", label: labels.pageReference, shortcut: "[[" },
      { action: "block-reference", label: labels.blockReference, shortcut: "((" },
      { action: "tag-page", label: labels.tagPage, shortcut: "#" },
    ];
    const extras: ReadonlyArray<readonly [QuickCommandAction, string | undefined, string]> = [
      ["heading1", labels.heading1, "H1"],
      ["heading2", labels.heading2, "H2"],
      ["heading3", labels.heading3, "H3"],
      ["quote", labels.quote, ">"],
    ];
    for (const [action, label, shortcut] of extras) {
      if (label) commands.push({ action, label, shortcut });
    }
    if (labels.divider && offerDivider) commands.push({ action: "divider", label: labels.divider, shortcut: "---" });
    if (labels.code && offerCode) commands.push({ action: "code", label: labels.code, shortcut: "```" });
    if (labels.extended) {
      for (const action of Object.keys(labels.extended) as ExtendedAction[]) {
        commands.push({ action, label: labels.extended[action], shortcut: action });
      }
    }
    return commands;
  }, [labels.extended, labels.blockReference, labels.code, labels.divider, labels.heading1, labels.heading2, labels.heading3, labels.image, labels.pageReference, labels.quote, labels.table, labels.tagPage, labels.todo, offerCode, offerDivider]);

  const options = useMemo(() => {
    const normalizedQuery = query?.trim().toLocaleLowerCase() ?? "";
    const expanded = definitions.flatMap((item): QuickCommandDefinition[] => {
      if (item.action !== "code" || !labels.codeInline) return [item];
      const inline = { ...item, label: labels.codeInline, shortcut: "`", inline: true };
      if (!normalizedQuery) return [item, inline];
      const markdown = labels.codeMarkdown ?? "Markdown " + item.label;
      return [
        inline, item,
        ...[4, 5].map((length) => ({
          ...item, label: markdown + " (" + length + ")", language: "markdown", shortcut: "`".repeat(length),
        })),
        ...codeLanguages.map(({ name, id }) => ({ ...item, label: name + " " + item.label, language: id })),
      ];
    });
    return expanded
      .filter(({ label, action, language }) =>
        [
          label,
          action,
          language ?? "",
          {
            date: "today 日期 今天",
            tomorrow: "明天",
            yesterday: "昨天",
            time: "时间",
            alias: "别名",
            embed: "嵌入",
            calc: "计算",
            query: "查询",
            timer: "计时器",
            template: "模板",
            pomo: "番茄钟",
            "word-count": "词数",
            "character-count": "字符数",
            callout: "提示",
            steps: "步骤",
            timeline: "时间线",
            whiteboard: "白板 Excalidraw",
            mermaid: "图表",
            kanban: "看板",
            diagram: "图表",
            math: "公式 数学 LaTeX",
            todo: "待办 任务",
            table: "表格",
            image: "图片",
            "page-reference": "页面引用",
            "block-reference": "块引用",
            "tag-page": "标签",
            code: "代码",
            divider: "分割线",
            heading1: "标题1",
            heading2: "标题2",
            heading3: "标题3",
            quote: "引用",
          }[action],
        ].some((value) => value.toLowerCase().includes(normalizedQuery)),
      )
      .map((definition) => new QuickCommandOption(definition));
  }, [definitions, query, labels.codeInline, labels.codeMarkdown]);

  const setKeyboardHighlight = useCallback(
    (index: number) => {
      if (options.length === 0) return;
      const normalizedIndex = ((index % options.length) + options.length) % options.length;
      keyboardSelectedIndexRef.current = normalizedIndex;
      setKeyboardSelectedIndex(normalizedIndex);
      editor.getRootElement()?.setAttribute("aria-activedescendant", `typeahead-item-${normalizedIndex}`);
      const item = options[normalizedIndex]?.ref?.current;
      const list = item?.parentElement;
      if (item && list) {
        const bottom = item.offsetTop + item.offsetHeight;
        if (item.offsetTop < list.scrollTop) list.scrollTop = item.offsetTop;
        else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
      }
    },
    [editor, options],
  );

  useEffect(() => {
    if (query === null) return;
    setKeyboardHighlight(0);
  }, [query, setKeyboardHighlight]);

  const applyCommandToTextNode = useCallback((node: TextNode, command: QuickCommandDefinition): boolean => {
    const { action } = command;
    if (action === "divider") return applyDivider(node);
    if (action === "code") return applyCodeBlock(node, command);
    const variant = variantForAction(action);
    if (variant) return applyBlockVariant(node, variant);
    if (action === "image") {
      const block = owningMegaBlock(node);
      if (!block) return false;
      const blockId = block.getBlockId();
      node.remove();
      queueMicrotask(() => editor.dispatchCommand(OPEN_IMAGE_DIALOG_COMMAND, blockId));
      return true;
    }
    if (action === "table") {
      const block = owningMegaBlock(node);
      if (!block) return false;
      const { source, firstCell } = $createRoamTable(2, 2);
      node.remove();
      block.insertAfter(source);
      if (block.getChildrenSize() === 0) block.remove();
      requestNewTableFocus(editor, source.getBlockId(), firstCell.getBlockId());
      firstCell.selectStart();
      return true;
    }
    if (action === "todo") {
      const block = owningMegaBlock(node);
      if (!block) return false;
      block.setVariant("todo");
      block.setTodoChecked(false);
      node.remove();
      if (block.getChildrenSize() === 1) {
        const text = $createTextNode("");
        block.append(text);
        text.select(0, 0);
      } else {
        block.selectEnd();
      }
      return true;
    }

    const trigger = triggerForAction(action);
    if (trigger === null) return false;
    node.setTextContent(trigger);
    node.selectEnd();
    return true;
  }, [editor]);

  const onSelectOption = useCallback(
    (option: QuickCommandOption, nodeToRemove: TextNode | null, closeMenu: () => void) => {
      closeMenu();
      if (!nodeToRemove) return;
      const applied = applyCommandToTextNode(nodeToRemove, option.definition);
      if (applied && (option.definition.action === "divider" || option.definition.action === "code")) queueMicrotask(() => editor.focus());
    },
    [applyCommandToTextNode, editor],
  );

  const setSelectOptionAndCleanUp = useCallback(
    (selectOptionAndCleanUp: ((option: QuickCommandOption) => void) | null) => {
      selectOptionAndCleanUpRef.current = selectOptionAndCleanUp;
    },
    [],
  );

  useEffect(() => {
    const selectKeyboardOption = (event: KeyboardEvent | null): boolean => {
      const option = options[keyboardSelectedIndexRef.current];
      const selectOptionAndCleanUp = selectOptionAndCleanUpRef.current;
      if (queryRef.current === null || query === null || !option || !selectOptionAndCleanUp) return false;

      // Use Lexical's own selection path here. It owns splitting the complete
      // slash query node, so multi-character follow-up triggers such as "(("
      // cannot be truncated by a second, competing editor update.
      event?.preventDefault();
      event?.stopImmediatePropagation();
      selectOptionAndCleanUp(option);
      return true;
    };

    return editor.registerCommand(KEY_ENTER_COMMAND, selectKeyboardOption, COMMAND_PRIORITY_CRITICAL);
  }, [editor, options, query]);

  useEffect(() => {
    const moveKeyboardSelection = (step: 1 | -1) => (event: KeyboardEvent | null): boolean => {
      if (queryRef.current === null || query === null || options.length === 0) return false;
      setKeyboardHighlight(keyboardSelectedIndexRef.current + step);
      event?.preventDefault();
      event?.stopImmediatePropagation();
      return true;
    };

    const unregisterArrowDown = editor.registerCommand(
      KEY_ARROW_DOWN_COMMAND,
      moveKeyboardSelection(1),
      COMMAND_PRIORITY_CRITICAL,
    );
    const unregisterArrowUp = editor.registerCommand(
      KEY_ARROW_UP_COMMAND,
      moveKeyboardSelection(-1),
      COMMAND_PRIORITY_CRITICAL,
    );
    return () => {
      unregisterArrowDown();
      unregisterArrowUp();
    };
  }, [editor, options.length, query, setKeyboardHighlight]);

  const handleQueryChange = useCallback(
    (nextQuery: string | null) => {
      if (nextQuery === null) clearMenuState();
    },
    [clearMenuState],
  );

  const handleTrigger = useCallback(
    (text: string, activeEditor: LexicalEditor) => {
      if ($inDocumentCodeBlock(activeEditor)) {
        clearMenuState();
        return null;
      }
      const found = TRIGGER_PATTERN.exec(text);
      if (!found) {
        clearMenuState();
        return null;
      }
      const slashQuery = found[1] ?? "";
      queryRef.current = slashQuery;
      setQuery(slashQuery);
      return {
        leadOffset: found.index + found[0].length - slashQuery.length - 1,
        matchingString: slashQuery,
        replaceableString: `/${slashQuery}`,
      };
    },
    [clearMenuState],
  );

  return (
    <LexicalTypeaheadMenuPlugin<QuickCommandOption>
      anchorClassName="mega-quick-command-anchor"
      commandPriority={COMMAND_PRIORITY_HIGH}
      menuRenderFn={(anchorRef, { selectOptionAndCleanUp, setHighlightedIndex }) =>
        anchorRef.current && query !== null && options.length > 0
          ? createPortal(
              <QuickCommandMenu
                query={query}
                labels={labels}
                options={options}
                selectedIndex={keyboardSelectedIndex}
                onHighlight={setKeyboardHighlight}
                onSelectOptionReady={setSelectOptionAndCleanUp}
                selectOptionAndCleanUp={selectOptionAndCleanUp}
                setHighlightedIndex={setHighlightedIndex}
              />,
              anchorRef.current,
            )
          : null
      }
      onClose={clearMenuState}
      onQueryChange={handleQueryChange}
      onSelectOption={onSelectOption}
      options={options}
      triggerFn={handleTrigger}
    />
  );
}
