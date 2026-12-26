"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { mergeRegister } from "@lexical/utils";
import {
  $getNearestNodeFromDOMNode,
  $getNodeByKey,
  $getSelection,
  $isRangeSelection,
  $isTextNode,
  $createTextNode,
  COMMAND_PRIORITY_HIGH,
  KEY_DOWN_COMMAND,
  FORMAT_TEXT_COMMAND,
  type LexicalEditor,
} from "lexical";
import {
  $createMegaCodeBlock,
  $createMegaHrBlock,
  $createMegaBlock,
  $isMegaBlockNode,
  $isMegaCodeBlockNode,
  $isMegaHrBlockNode,
  generateBlockId,
  type MegaBlockNode,
} from "@megaui/content";
import { $getSelectedMegaBlock } from "../commands";
import { registerOutlineConvergence } from "./outline-convergence";
import { $selectedBlocks } from "./outline-clipboard";
import { $isolateOutlineEdit } from "./outline-history";
import { $megaCodeBlockFromNode } from "./code-block";

function $roots() {
  const selected = new Set($selectedBlocks());
  return [...selected].filter(
    (block) => !block.getParents().some((p) => $isMegaBlockNode(p) && selected.has(p)),
  );
}

function $move(editor: LexicalEditor, blocks: MegaBlockNode[], key: string, shift: boolean) {
  const first = blocks[0]!;
  const last = blocks.at(-1)!;
  const parent = first.getParent();
  if (!parent || blocks.some((n) => !n.getParent()?.is(parent))) return false;
  if (
    blocks.some(
      (block) => editor.getElementByKey(block.getKey())?.dataset.megaBlockFocus === "target",
    )
  )
    return false;
  const previous = first.getPreviousSibling();
  const next = last.getNextSibling();
  if (key === "Tab" && shift && $isMegaBlockNode(parent)) {
    if (editor.getElementByKey(parent.getKey())?.dataset.megaBlockFocus === "target") return false;
    for (const block of blocks.slice().reverse()) parent.insertAfter(block);
  } else if (key === "Tab" && !shift && $isMegaBlockNode(previous)) {
    previous.setCollapsed(false);
    previous.append(...blocks);
  } else if (key === "ArrowUp" && $isMegaBlockNode(previous)) {
    for (const block of blocks) previous.insertBefore(block);
  } else if (key === "ArrowDown" && $isMegaBlockNode(next)) {
    for (const block of blocks.slice().reverse()) next.insertAfter(block);
  } else return false;
  $isolateOutlineEdit(editor);
  return true;
}

function $key(editor: LexicalEditor, event: KeyboardEvent) {
  if (event.isComposing || editor.isComposing() || !editor.isEditable()) return false;
  const selection = $getSelection();
  if (!$isRangeSelection(selection) || $megaCodeBlockFromNode(selection.anchor.getNode()))
    return false;
  const key = event.key;
  if ((event.metaKey || event.ctrlKey) && event.shiftKey && key.toLowerCase() === "h") {
    selection.formatText("highlight");
    return true;
  }
  if (selection.isCollapsed()) {
    if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey) {
      const current = $getSelectedMegaBlock();
      if (!current || document.querySelector('[data-mega-typeahead="open"]')) return false;
      if (key === "Enter" && ["text", "todo"].includes(current.getVariant())) {
        const done = current.getVariant() === "todo" && current.getTodoChecked();
        const checked = current.getVariant() === "todo" && !done;
        current.setVariant(done ? "text" : "todo").setTodoChecked(checked);
        $isolateOutlineEdit(editor);
        return true;
      }
      if (
        (key === "ArrowUp" || key === "ArrowDown") &&
        current
          .getChildren()
          .some((n) => $isMegaBlockNode(n) || $isMegaCodeBlockNode(n) || $isMegaHrBlockNode(n))
      ) {
        current.setCollapsed(key === "ArrowUp");
        $isolateOutlineEdit(editor);
        return true;
      }
    }
    if (key !== "Enter" && key !== " ") return false;
    const block = $getSelectedMegaBlock();
    const text = selection.anchor.getNode();
    if (
      !block ||
      !$isTextNode(text) ||
      text.hasFormat("code") ||
      text.getTextContent() !== "---" ||
      selection.anchor.offset !== 3 ||
      block.getChildrenSize() !== 1 ||
      block.getVariant() !== "text" ||
      event.shiftKey ||
      event.ctrlKey ||
      event.metaKey ||
      editor.getElementByKey(block.getKey())?.dataset.megaBlockFocus === "target"
    )
      return false;
    block
      .replace($createMegaHrBlock(block.getBlockId()))
      .insertAfter($createMegaBlock("text", generateBlockId()))
      .selectStart();
    $isolateOutlineEdit(editor);
    return true;
  }
  const blocks = $roots();
  if (blocks.length < 2) return false;
  if (key === "Tab" || (event.altKey && (key === "ArrowUp" || key === "ArrowDown")))
    return $move(editor, blocks, key, event.shiftKey);
  if (key !== "Delete" && key !== "Backspace") return false;
  const start = selection.isBackward() ? selection.focus : selection.anchor;
  const end = selection.isBackward() ? selection.anchor : selection.focus;
  if (
    start.offset ||
    !blocks[0]?.getFirstChild()?.is(start.getNode()) ||
    end.offset !== end.getNode().getTextContentSize() ||
    !blocks.at(-1)?.getLastDescendant()?.is(end.getNode())
  )
    return false;
  blocks[0].insertBefore($createMegaBlock("text", generateBlockId())).selectStart();
  blocks.forEach((b) => b.remove());
  $isolateOutlineEdit(editor);
  return true;
}

function $plainBlock() {
  const block = $getSelectedMegaBlock();
  return block &&
    block.getChildren().every((node) => $isTextNode(node) && node.getType() === "text")
    ? block
    : null;
}

function registerDrag(editor: LexicalEditor) {
  return editor.registerRootListener((root) => {
    if (!root) return;
    const down = (event: PointerEvent) => {
      if (!editor.isEditable() || event.button !== 0 || !(event.target instanceof Element)) return;
      const el = event.target.closest<HTMLElement>("[data-mega-block][data-block-id]");
      if (
        !el ||
        !root.contains(el) ||
        el.closest('[data-mega-content="reader"]') ||
        el.dataset.megaBlockFocus === "target"
      )
        return;
      const box = el.getBoundingClientRect();
      if (event.clientX - box.left > 19 || event.clientY - box.top > 28) return;
      const key = editor.read(() => $getNearestNodeFromDOMNode(el)?.getKey());
      if (!key) return;
      event.preventDefault();
      let target: HTMLElement | null = null;
      let before = false;
      function move(e: PointerEvent) {
        if (Math.abs(e.clientY - event.clientY) < 6) return;
        target?.removeAttribute("data-drop");
        target =
          document
            .elementFromPoint(e.clientX, e.clientY)
            ?.closest<HTMLElement>("[data-mega-block][data-block-id]") ?? null;
        if (
          !target ||
          !root?.contains(target) ||
          el?.contains(target) ||
          target.dataset.megaBlockFocus === "target" ||
          target.closest('[data-mega-content="reader"]')
        ) {
          target = null;
          return;
        }
        before = e.clientY < target.getBoundingClientRect().top + 14;
        target.dataset.drop = before ? "before" : "after";
        e.preventDefault();
      }
      function stop(e: PointerEvent) {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", stop);
        window.removeEventListener("pointercancel", stop);
        target?.removeAttribute("data-drop");
        if (!target || e.type !== "pointerup" || !editor.isEditable() || !target.isConnected)
          return;
        editor.update(() => {
          const from = $getNodeByKey(key!);
          const to = $getNearestNodeFromDOMNode(target!);
          if (
            !$isMegaBlockNode(from) ||
            !$isMegaBlockNode(to) ||
            from.is(to) ||
            from.isParentOf(to)
          )
            return;
          if (before) to.insertBefore(from);
          else to.insertAfter(from);
          from.selectStart();
          $isolateOutlineEdit(editor);
        });
      }
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", stop);
      window.addEventListener("pointercancel", stop);
    };
    root.addEventListener("pointerdown", down);
    return () => root.removeEventListener("pointerdown", down);
  });
}

export function OutlineTools() {
  const [editor] = useLexicalComposerContext();
  const [anchor, setAnchor] = useState<{ top: number; left: number; plain: boolean } | null>(null);
  useEffect(() => {
    function hide() {
      setAnchor(null);
    }
    function show() {
      const root = editor.getRootElement();
      const selection = window.getSelection();
      if (
        !root ||
        !selection?.rangeCount ||
        selection.isCollapsed ||
        !root.contains(selection.anchorNode) ||
        !root.contains(selection.focusNode)
      )
        return hide();
      const rect = selection.getRangeAt(0).getBoundingClientRect();
      const state = editor.getEditorState().read(() => {
        const range = $getSelection();
        if (!$isRangeSelection(range) || range.getNodes().some((n) => $megaCodeBlockFromNode(n)))
          return null;
        return { plain: !!$plainBlock() && $selectedBlocks().length === 1 };
      });
      if (!state) return hide();
      setAnchor({
        left: Math.max(4, Math.min(rect.left, window.innerWidth - 244)),
        top: Math.max(6, rect.top - 42),
        ...state,
      });
    }
    document.addEventListener("selectionchange", show);
    window.addEventListener("scroll", hide, true);
    return mergeRegister(
      () => document.removeEventListener("selectionchange", show),
      () => window.removeEventListener("scroll", hide, true),
      registerDrag(editor),
      registerOutlineConvergence(editor),
      editor.registerCommand(
        KEY_DOWN_COMMAND,
        (event) => {
          if (!$key(editor, event)) return false;
          event.preventDefault();
          return true;
        },
        COMMAND_PRIORITY_HIGH,
      ),
    );
  }, [editor]);
  if (!anchor) return null;
  const zh = document.documentElement.lang.startsWith("zh");
  const labels = zh
    ? ["加粗", "斜体", "删除线", "高亮", "行内代码", "转换为代码块"]
    : ["Bold", "Italic", "Strikethrough", "Highlight", "Inline code", "Convert to code block"];
  return createPortal(
    <div
      data-mega-content="formatting"
      role="toolbar"
      style={{ top: anchor.top, left: anchor.left }}
      onMouseDown={(e) => e.preventDefault()}
    >
      {(["bold", "italic", "strikethrough", "highlight", "code"] as const).map((format, i) => (
        <button
          type="button"
          key={format}
          title={labels[i]}
          aria-label={labels[i]}
          onClick={() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, format)}
        >
          {
            [<b key="b">B</b>, <em key="i">I</em>, <s key="s">S</s>, <mark key="h">H</mark>, "‹›"][
              i
            ]
          }
        </button>
      ))}
      {anchor.plain && (
        <button
          type="button"
          aria-label={labels[5]}
          title={labels[5]}
          onClick={() =>
            editor.update(() => {
              const block = $plainBlock();
              if (
                !block ||
                editor.getElementByKey(block.getKey())?.dataset.megaBlockFocus === "target"
              )
                return;
              const code = $createMegaCodeBlock(block.getBlockId());
              code.append($createTextNode(block.getTextContent()));
              block.replace(code);
              code.selectEnd();
              $isolateOutlineEdit(editor);
            })
          }
        >
          {"{ }"}
        </button>
      )}
    </div>,
    document.body,
  );
}
