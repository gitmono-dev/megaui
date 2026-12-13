"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { $getNodeByKey, $nodesOfType, type LexicalEditor } from "lexical";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { MegaCodeBlockNode, $isMegaCodeBlockNode } from "@megaui/content";
import { getTranslation } from "@megaui/i18n";
import { codeLanguages, detectCodeLanguage } from "../code-languages";

interface CodeView {
  element: HTMLElement;
  nodeKey: string;
  language: string;
  source: string;
}

function useHighlight({ element, source, language }: CodeView) {
  useEffect(() => {
    if (!language || language === "text" || !source || source.length > 100_000 ||
        typeof Highlight === "undefined" || !CSS.highlights) return;
    let cancelled = false;
    let clear: (() => void) | undefined;
    const timer = setTimeout(async () => {
      try {
        const { tokenizeCode, paintCode } = await import("../code-highlight");
        if (cancelled) return;
        const tokens = await tokenizeCode(source, language);
        if (!cancelled && element.isConnected) clear = paintCode(element, tokens);
      } catch {
        // Offline or unsupported grammars leave the original text readable.
      }
    }, 60);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      clear?.();
    };
  }, [element, source, language]);
}

function braceFolds(lines: string[]) {
  const stack: number[] = [];
  const pairs = new Map<number, number>();
  lines.forEach((line, index) => {
    if (/^\s*}/.test(line)) {
      const start = stack.pop();
      if (start !== undefined && index > start + 1) pairs.set(start, index);
    }
    if (/\{\s*(?:\/\/.*)?$/.test(line) && !/^\s*\/\//.test(line)) stack.push(index);
  });
  return pairs;
}

function CodeControls({ view, editor, reader }: { view: CodeView; editor: LexicalEditor; reader: boolean }) {
  const { element, nodeKey, language, source } = view;
  const detected = detectCodeLanguage(source);
  const grammar = language.toLowerCase() || detected;
  useHighlight({ ...view, language: reader ? "" : grammar });
  const controls = useRef<HTMLDivElement>(null);
  const [collapsed, setCollapsed] = useState<{ source: string; start: number } | null>(null);
  const labels = getTranslation(element.closest("[lang]")?.getAttribute("lang")?.startsWith("zh") ? "zh-CN" : "en").workspace.docEdit.slashMenu;
  const lines = source.split("\n");
  const folds = element.querySelectorAll("br").length >= lines.length - 1 ? braceFolds(lines) : new Map<number, number>();
  const start = collapsed?.source === source ? collapsed.start : -1;
  const end = folds.get(start) ?? -1;
  const visible = useMemo(() => Array.from({ length: lines.length }, (_, index) => index).filter((line) => line <= start || line > end), [start, end, lines.length]);

  useLayoutEffect(() => {
    element.dataset.codeLines = visible.map((line) => line + 1).join("\n");
    element.style.setProperty("--code-digits", String(lines.length).length + "ch");
    if (end < 0) return;
    let line = 0;
    const hidden: Element[] = [];
    for (const child of Array.from(element.children)) {
      if (child.tagName === "BR") line++;
      if (line > start && line <= end) {
        child.setAttribute("data-code-folded", "");
        hidden.push(child);
      }
    }
    const expand = () => setCollapsed(null);
    element.addEventListener("pointerdown", expand);
    element.addEventListener("beforeinput", expand);
    return () => {
      for (const child of hidden) child.removeAttribute("data-code-folded");
      element.removeEventListener("pointerdown", expand);
      element.removeEventListener("beforeinput", expand);
    };
  }, [element, start, end, source, lines.length, visible]);

  useLayoutEffect(() => {
    const layer = controls.current;
    const root = editor.getRootElement();
    if (!layer || !root) return;
    function position() {
      if (!layer || !layer.parentElement) return;
      const rect = element.getBoundingClientRect();
      layer.hidden = !rect.height;
      const parent = layer.parentElement.getBoundingClientRect();
      layer.style.top = rect.top - parent.top + "px";
      layer.style.left = rect.left - parent.left + "px";
      layer.style.width = rect.width + "px";
      layer.style.height = rect.height + "px";
    }
    position();
    const resize = typeof ResizeObserver !== "undefined" ? new ResizeObserver(position) : null;
    resize?.observe(root);
    resize?.observe(element);
    const unregister = editor.registerUpdateListener(position);
    return () => {
      unregister();
      resize?.disconnect();
    };
  }, [editor, element]);

  function changeLanguage(value: string) {
    if (!editor.isEditable()) return;
    editor.update(() => {
      const node = $getNodeByKey(nodeKey);
      if ($isMegaCodeBlockNode(node)) node.setLanguage(value);
    });
  }

  return (
    <div data-mega-content="code-controls" ref={controls}>
      {visible.map((line, index) => folds.has(line) && (
        <button
          key={line}
          type="button"
          data-mega-content="code-fold"
          aria-label={line === start ? labels.codeUnfold : labels.codeFold}
          aria-expanded={line !== start}
          style={{ top: 4 + index * 21, left: `calc(var(--mega-outliner-leading, 24px) + ${String(lines.length).length}ch + 8px)` }}
          onClick={() => setCollapsed(line === start ? null : { source, start: line })}
        />
      ))}
      {reader || !editor.isEditable() ? (
        <span data-mega-content="code-language">{grammar || labels.codeText}</span>
      ) : (
        <select
          aria-label={labels.codeLanguage}
          data-mega-content="code-language"
          value={language}
          onChange={(event) => changeLanguage(event.currentTarget.value)}
        >
          <option value="">{detected ? detected + " · " + labels.codeAuto : labels.codeAuto}</option>
          <option value="text">{labels.codeText}</option>
          {language && language !== "text" && !codeLanguages.some(({ id }) => id === language) &&
            <option value={language}>{language}</option>}
          {codeLanguages.map(({ id }) => <option key={id} value={id}>{id}</option>)}
        </select>
      )}
    </div>
  );
}

/** Controls stay outside contenteditable, so copy, history and collaboration only see the source. */
export function CodeSurfacePlugin({ reader = false }: { reader?: boolean }) {
  const [editor] = useLexicalComposerContext();
  const [views, setViews] = useState<CodeView[]>([]);
  useEffect(() => {
    const sync = () => {
      const next = editor.getEditorState().read(() => $nodesOfType(MegaCodeBlockNode).flatMap((node) => {
        const nodeKey = node.getKey();
        const element = editor.getElementByKey(nodeKey);
        return element ? [{ element, nodeKey, language: node.getLanguage() ?? "", source: node.getTextContent() }] : [];
      }));
      setViews(next);
    };
    sync();
    return editor.registerMutationListener(MegaCodeBlockNode, sync, { skipInitialization: true });
  }, [editor]);
  return views.map((view) => <CodeControls key={view.nodeKey} editor={editor} view={view} reader={reader} />);
}
