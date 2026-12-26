/**
 * megaui:libs/react-shared/components/mega/content/plugins/block-structure.tsx@0ff3a9d
 *
 * Adapted to @megaui/content invariants and local commands. Local behavior also
 * converts TODO on Backspace and checks the full inline path before merging rows,
 * so a cursor after a reference is never mistaken for the start of its block.
 */
"use client";

import { createContext, useContext, useEffect, type ReactNode } from "react";
import {
  $createTextNode,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  $isTextNode,
  type LexicalEditor,
  type LexicalNode,
  type TextNode,
  COMMAND_PRIORITY_LOW,
  KEY_ARROW_DOWN_COMMAND,
  KEY_ARROW_UP_COMMAND,
  KEY_BACKSPACE_COMMAND,
  KEY_ENTER_COMMAND,
  KEY_SPACE_COMMAND,
  KEY_TAB_COMMAND,
} from "lexical";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { $isRoamMacroNode, registerMegaContentInvariants } from "@megaui/content";
import {
  $applyMegaBlockMarkdownPrefix,
  $getMegaBlockInlineText,
  $getSelectedMegaBlock,
  $indentMegaBlock,
  $mergeMegaBlockWithPrevious,
  $moveMegaBlockDown,
  $moveMegaBlockUp,
  $outdentMegaBlock,
  $splitMegaBlockAtSelection,
} from "../commands";
import { $createMegaBlock, $isMegaBlockNode, generateBlockId, type MegaBlockNode } from "@megaui/content";
import { $isolateOutlineEdit } from "./outline-history";
import { $megaCodeBlockFromNode } from "./code-block";

type SplitAtSelection = (placement?: "sibling" | "child") => boolean;

/** Package-internal. `comment` and `chat` keep the previous split; everything else preserves inline content. */
export const megaBlockSplitContext = createContext<SplitAtSelection>($splitMegaBlockAtSelection);

/** Package-internal. Document editors type a space inside code instead of applying a line prefix. */
const documentCodeSpaceContext = createContext(false);

/** Package-internal. Document editors (and standalone BlockStructurePlugin) handle ordered-list `1.` Space, Enter inheritance, and block-start Backspace clearing. */
const orderedListInputContext = createContext(true);

function $splitLegacyMegaBlockAtSelection(placement: "sibling" | "child" = "sibling"): boolean {
  const selection = $getSelection();
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) return false;
  const block = $getSelectedMegaBlock();
  if (!block) return false;
  const anchorNode = selection.anchor.getNode();
  const newBlock = $createMegaBlock("text", generateBlockId());
  if ($isTextNode(anchorNode)) {
    const fullText = anchorNode.getTextContent();
    const offset = selection.anchor.offset;
    anchorNode.setTextContent(fullText.slice(0, offset));
    const after = fullText.slice(offset);
    if (after.length > 0) newBlock.append($createTextNode(after));
  }
  if (placement === "child") {
    const firstChild = block.getChildren().find($isMegaBlockNode);
    if (firstChild) firstChild.insertBefore(newBlock);
    else block.append(newBlock);
    block.setCollapsed(false);
  } else {
    block.insertAfter(newBlock);
  }
  newBlock.selectStart();
  return true;
}

export function MegaBlockSplitMode({
  legacy,
  orderedListInput = !legacy,
  protectCodeSpace = false,
  children,
}: {
  legacy: boolean;
  orderedListInput?: boolean;
  protectCodeSpace?: boolean;
  children: ReactNode;
}) {
  return (
    <megaBlockSplitContext.Provider value={legacy ? $splitLegacyMegaBlockAtSelection : $splitMegaBlockAtSelection}>
      <documentCodeSpaceContext.Provider value={protectCodeSpace}>
        <orderedListInputContext.Provider value={orderedListInput}>
          {children}
        </orderedListInputContext.Provider>
      </documentCodeSpaceContext.Provider>
    </megaBlockSplitContext.Provider>
  );
}

function pendingPrefixLength(text: string): number {
  const probe = `${text} `;
  if (/^#\s/.test(probe) || text === "#") return 1;
  if (/^##\s/.test(probe) || text === "##") return 2;
  if (/^###\s/.test(probe) || text === "###") return 3;
  if (/^>\s/.test(probe) || text === ">") return 1;
  if (/^- \[[ xX]\]\s/.test(probe) || /^- \[[ xX]\]$/.test(text)) return 5;
  return 0;
}

function $prefixUsesCode(block: MegaBlockNode): boolean {
  let remaining = pendingPrefixLength($getMegaBlockInlineText(block));
  if (remaining === 0) return false;
  for (const child of block.getChildren()) {
    if (remaining <= 0) return false;
    if ($isRoamMacroNode(child)) continue;
    if (!$isTextNode(child)) return true;
    if (child.hasFormat("code") || $megaCodeBlockFromNode(child)) return true;
    remaining -= child.getTextContentSize();
  }
  return false;
}

function $spaceStaysInCode(): boolean {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) return false;
  const anchor = selection.anchor.getNode();
  const focus = selection.focus.getNode();
  if ($megaCodeBlockFromNode(anchor) || $megaCodeBlockFromNode(focus)) return true;
  if ($isTextNode(anchor) && anchor.hasFormat("code")) return true;
  if ($isTextNode(focus) && focus.hasFormat("code")) return true;
  if (selection.getNodes().some((item) => $megaCodeBlockFromNode(item) !== null || ($isTextNode(item) && item.hasFormat("code")))) {
    return true;
  }
  if (selection.isCollapsed()) {
    if (selection.anchor.offset === 0 && $isTextNode(anchor)) {
      const previous = anchor.getPreviousSibling();
      if ($isTextNode(previous) && previous.hasFormat("code")) return true;
    }
    if ($isElementNode(anchor) && selection.anchor.offset > 0) {
      const previous = anchor.getChildAtIndex(selection.anchor.offset - 1);
      if ($isTextNode(previous) && previous.hasFormat("code")) return true;
    }
  }
  const block = $getSelectedMegaBlock();
  return block !== null && $prefixUsesCode(block);
}

function documentCodeSelection(editor: LexicalEditor): boolean {
  if (editor.getRootElement()?.closest("[data-mega-content-preset]")?.getAttribute("data-mega-content-preset") !== "document") return false;
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) return false;
  return $megaCodeBlockFromNode(selection.anchor.getNode()) !== null;
}

function isAtBlockStart(): boolean {
  const selection = $getSelection();
  if (!$isRangeSelection(selection) || !selection.isCollapsed() || selection.anchor.offset !== 0) {
    return false;
  }
  const block = $getSelectedMegaBlock();
  if (!block) return false;
  // Offset zero in a text node after a chip is still the middle of the row.
  let node: LexicalNode | null = selection.anchor.getNode();
  while (node && !node.is(block)) {
    let previous = node.getPreviousSibling();
    while ($isRoamMacroNode(previous)) previous = previous.getPreviousSibling();
    if (previous) return false;
    node = node.getParent();
  }
  return node !== null;
}

function $applyOrderedListPrefix(): boolean {
  const selection = $getSelection();
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) return false;
  const anchor = selection.anchor.getNode();
  if ($megaCodeBlockFromNode(anchor) !== null) return false;
  const block = $getSelectedMegaBlock();
  if (!block) return false;

  const anchorOffset = selection.anchor.offset;
  const children = block.getChildren();
  const prefixSegments: Array<{ node: TextNode; length: number }> = [];
  let collected = "";
  let reachedCaret = false;

  if (anchor.is(block)) {
    for (let i = 0; i < anchorOffset; i += 1) {
      const child = children[i];
      if (!child) break;
      if ($isRoamMacroNode(child) && collected.length === 0) continue;
      if (!$isTextNode(child) || child.hasFormat("code")) return false;
      const value = child.getTextContent();
      collected += value;
      prefixSegments.push({ node: child, length: value.length });
      if (collected.length > 2) return false;
    }
    reachedCaret = true;
  } else {
    if (!$isTextNode(anchor) || anchor.getParent() !== block) return false;
    for (const child of children) {
      if ($isRoamMacroNode(child) && collected.length === 0) continue;
      if (child.is(anchor)) {
        if (anchor.hasFormat("code")) return false;
        const head = anchor.getTextContent().slice(0, anchorOffset);
        collected += head;
        if (anchorOffset > 0) prefixSegments.push({ node: anchor, length: anchorOffset });
        reachedCaret = true;
        break;
      }
      if (!$isTextNode(child) || child.hasFormat("code")) return false;
      const value = child.getTextContent();
      collected += value;
      prefixSegments.push({ node: child, length: value.length });
      if (collected.length > 2) return false;
    }
  }

  if (!reachedCaret || collected !== "1.") return false;

  let landingText: TextNode | null = null;
  for (const segment of prefixSegments) {
    const size = segment.node.getTextContentSize();
    if (segment.length >= size) {
      segment.node.remove();
    } else {
      segment.node.spliceText(0, segment.length, "", false);
      landingText = segment.node;
    }
  }

  block.setListKind("ordered");

  if (landingText && landingText.isAttached()) {
    landingText.select(0, 0);
  } else {
    const firstNonMacroIndex = block.getChildren().findIndex((child) => !$isRoamMacroNode(child));
    const firstNonMacro = firstNonMacroIndex >= 0 ? block.getChildAtIndex(firstNonMacroIndex) : null;
    if ($isTextNode(firstNonMacro)) {
      firstNonMacro.select(0, 0);
    } else {
      const index = firstNonMacroIndex >= 0 ? firstNonMacroIndex : block.getChildrenSize();
      block.select(index, index);
    }
  }
  return true;
}

/** CE-31: Roam-style block structure keys (Tab/Enter/Backspace/⌥↑↓). */
export function BlockStructurePlugin({
  allowNesting = true,
  registerInvariants = true,
}: {
  allowNesting?: boolean;
  registerInvariants?: boolean;
} = {}) {
  const [editor] = useLexicalComposerContext();
  const splitAtSelection = useContext(megaBlockSplitContext);
  const protectCodeSpace = useContext(documentCodeSpaceContext);
  const orderedListInput = useContext(orderedListInputContext);

  useEffect(() => {
    const unregisterInvariants = registerInvariants ? registerMegaContentInvariants(editor) : () => {};

    const unregisterTab = editor.registerCommand(
      KEY_TAB_COMMAND,
      (event) => {
        if (event?.isComposing || editor.isComposing() || documentCodeSelection(editor))
          return false;
        if (!allowNesting) {
          return false;
        }
        const block = $getSelectedMegaBlock();
        if (!block) {
          return false;
        }
        const handled = event?.shiftKey ? $outdentMegaBlock(block) : $indentMegaBlock(block);
        if (handled) {
          event?.preventDefault();
        }
        return handled;
      },
      COMMAND_PRIORITY_LOW,
    );

    const unregisterEnter = editor.registerCommand(
      KEY_ENTER_COMMAND,
      (event) => {
        if (
          event?.isComposing ||
          editor.isComposing() ||
          event?.shiftKey ||
          documentCodeSelection(editor)
        )
          return false;
        let handled = false;
        editor.update(() => {
          handled = splitAtSelection("sibling");
          if (handled && registerInvariants) $isolateOutlineEdit(editor);
        });
        if (handled) {
          event?.preventDefault();
        }
        return handled;
      },
      COMMAND_PRIORITY_LOW,
    );

    const unregisterBackspace = editor.registerCommand(
      KEY_BACKSPACE_COMMAND,
      (event) => {
        if (event?.isComposing || editor.isComposing() || documentCodeSelection(editor))
          return false;
        if (!isAtBlockStart()) {
          return false;
        }
        const block = $getSelectedMegaBlock();
        if (!block) return false;
        let handled: boolean;
        if (orderedListInput && block.getListKind() === "ordered") {
          block.setListKind(null);
          handled = true;
        } else if (block.getVariant() === "todo") {
          block.setVariant("text");
          block.setTodoChecked(false);
          handled = true;
        } else {
          handled = $mergeMegaBlockWithPrevious(block);
        }
        if (handled) event?.preventDefault();
        return handled;
      },
      COMMAND_PRIORITY_LOW,
    );

    const unregisterArrowUp = editor.registerCommand(
      KEY_ARROW_UP_COMMAND,
      (event) => {
        if (!event?.altKey) {
          return false;
        }
        let handled = false;
        editor.update(() => {
          const block = $getSelectedMegaBlock();
          if (!block) {
            return;
          }
          handled = $moveMegaBlockUp(block);
        });
        if (handled) {
          event.preventDefault();
        }
        return handled;
      },
      COMMAND_PRIORITY_LOW,
    );

    const unregisterArrowDown = editor.registerCommand(
      KEY_ARROW_DOWN_COMMAND,
      (event) => {
        if (!event?.altKey) {
          return false;
        }
        let handled = false;
        editor.update(() => {
          const block = $getSelectedMegaBlock();
          if (!block) {
            return;
          }
          handled = $moveMegaBlockDown(block);
        });
        if (handled) {
          event.preventDefault();
        }
        return handled;
      },
      COMMAND_PRIORITY_LOW,
    );

    const unregisterSpace = editor.registerCommand(
      KEY_SPACE_COMMAND,
      (event) => {
        if (protectCodeSpace && $spaceStaysInCode()) return false;
        const handled = (orderedListInput && $applyOrderedListPrefix()) || $applyMegaBlockMarkdownPrefix(true);
        if (handled) {
          event?.preventDefault();
        }
        return handled;
      },
      COMMAND_PRIORITY_LOW,
    );

    return () => {
      unregisterInvariants();
      unregisterTab();
      unregisterEnter();
      unregisterBackspace();
      unregisterArrowUp();
      unregisterArrowDown();
      unregisterSpace();
    };
  }, [allowNesting, editor, orderedListInput, protectCodeSpace, registerInvariants, splitAtSelection]);

  return null;
}
