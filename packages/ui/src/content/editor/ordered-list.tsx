"use client";

import * as React from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { $getRoot, type LexicalEditor, type LexicalNode } from "lexical";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import {
  $isMegaBlockNode,
  $isMegaCodeBlockNode,
  $isMegaHrBlockNode,
  $isMegaOutlineTableNode,
  $isMegaTableBlockNode,
} from "@megaui/content";

type OrderedListMarker = Readonly<{
  blockId: string;
  index: number;
  left: number;
  top: number;
}>;

function isInterruptingBlockContainer(node: LexicalNode): boolean {
  return (
    $isMegaCodeBlockNode(node) ||
    $isMegaHrBlockNode(node) ||
    $isMegaTableBlockNode(node) ||
    $isMegaOutlineTableNode(node)
  );
}

/**
 * Computes 1-based ordered indices for every `listKind="ordered"` MegaBlockNode
 * under each parent container. Any non-ordered block container breaks the run;
 * non-block inline nodes belonging to the parent do not.
 */
function collectOrderedIndices(
  nodes: readonly LexicalNode[],
  result: Map<string, number>,
  start = 1,
): void {
  let counter = start - 1;
  for (const node of nodes) {
    if ($isMegaBlockNode(node)) {
      if (node.getListKind() === "ordered") {
        counter += 1;
        result.set(node.getKey(), counter);
      } else {
        counter = 0;
      }
      collectOrderedIndices(node.getChildren(), result);
    } else if (isInterruptingBlockContainer(node)) {
      counter = 0;
    }
  }
}

/** Syncs `data-list-index` DOM attributes without mutating serialized Lexical state. */
export function syncOrderedListIndices(
  editor: LexicalEditor,
  rootElement: HTMLElement,
  start = 1,
): ReadonlyArray<readonly [HTMLElement, number]> {
  const indices = new Map<string, number>();
  editor.getEditorState().read(() => {
    collectOrderedIndices($getRoot().getChildren(), indices, start);
  });

  const orderedElements = new Set<HTMLElement>();
  const resolved: Array<readonly [HTMLElement, number]> = [];
  for (const [key, index] of indices) {
    const element = editor.getElementByKey(key);
    if (!element) continue;
    orderedElements.add(element);
    resolved.push([element, index]);
    const value = String(index);
    if (element.getAttribute("data-list-index") !== value) {
      element.setAttribute("data-list-index", value);
    }
  }

  const ownerSurface = rootElement.closest('[data-mega-content="reader"], [data-mega-content="editor"]');
  for (const stale of rootElement.querySelectorAll<HTMLElement>("[data-list-index]")) {
    if (orderedElements.has(stale)) continue;
    if (stale.closest('[data-mega-content="reader"], [data-mega-content="editor"]') !== ownerSurface) continue;
    stale.removeAttribute("data-list-index");
  }

  return resolved;
}

function collectVisibleMarkers(
  rootElement: HTMLElement,
  overlay: HTMLElement,
  entries: ReadonlyArray<readonly [HTMLElement, number]>,
): readonly OrderedListMarker[] {
  const overlayRect = overlay.getBoundingClientRect();
  const outliner = rootElement.closest('[data-mega-content="outliner"]');
  const focused = Boolean(outliner?.hasAttribute("data-mega-block-focus"));

  const markers: OrderedListMarker[] = [];
  for (const [block, index] of entries) {
    const blockId = block.dataset.blockId;
    if (!blockId) continue;
    if (block.closest('[data-mega-content="reader"]')) continue;
    if (focused && !block.hasAttribute("data-mega-block-focus")) continue;
    if (block.parentElement?.closest('[data-mega-block][data-collapsed="true"]')) continue;
    const rect = block.getBoundingClientRect();
    markers.push({
      blockId,
      index,
      left: rect.left - overlayRect.left + 4,
      top: rect.top - overlayRect.top + 3,
    });
  }
  return markers;
}

function markersMatch(
  left: readonly OrderedListMarker[],
  right: readonly OrderedListMarker[],
): boolean {
  return (
    left.length === right.length &&
    left.every((marker, index) => {
      const candidate = right[index];
      return (
        candidate?.blockId === marker.blockId &&
        candidate.index === marker.index &&
        candidate.left === marker.left &&
        candidate.top === marker.top
      );
    })
  );
}

const OBSERVED_ATTRIBUTES = [
  "data-collapsed",
  "data-list-kind",
  "data-mega-block",
  "data-mega-block-focus",
  "data-todo-checked",
];

/**
 * Shared ordered-list index projection for both MegaContentEditor and
 * MegaContentReaderCore. Writes `data-list-index` onto DOM nodes (never into
 * serialized editor state) and optionally renders visible index markers in an
 * overlay outside contentEditable so outliner bullets, checkboxes, and guide
 * lines remain intact.
 */
export function OrderedListIndexPlugin({
  showMarkers = false,
  start = 1,
}: {
  readonly showMarkers?: boolean;
  readonly start?: number;
} = {}): React.JSX.Element | null {
  const [editor] = useLexicalComposerContext();
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const [markers, setMarkers] = useState<readonly OrderedListMarker[]>([]);

  const sync = useCallback(() => {
    const rootElement = editor.getRootElement();
    if (!rootElement) {
      if (showMarkers) setMarkers((current) => (current.length === 0 ? current : []));
      return;
    }
    const entries = syncOrderedListIndices(editor, rootElement, start);
    if (!showMarkers) return;
    const overlay = overlayRef.current;
    if (!overlay) return;
    const next = collectVisibleMarkers(rootElement, overlay, entries);
    setMarkers((current) => (markersMatch(current, next) ? current : next));
  }, [editor, showMarkers, start]);

  useEffect(() => {
    let domObserver: MutationObserver | undefined;
    let outlinerObserver: MutationObserver | undefined;
    let resizeObserver: ResizeObserver | undefined;

    const attachRootObservers = (rootElement: HTMLElement | null) => {
      domObserver?.disconnect();
      outlinerObserver?.disconnect();
      resizeObserver?.disconnect();
      domObserver = undefined;
      outlinerObserver = undefined;
      resizeObserver = undefined;
      if (!rootElement) return;

      if (typeof MutationObserver !== "undefined") {
        domObserver = new MutationObserver(sync);
        domObserver.observe(rootElement, {
          attributeFilter: OBSERVED_ATTRIBUTES,
          attributes: true,
          childList: true,
          subtree: true,
        });
        const outliner = rootElement.closest('[data-mega-content="outliner"]');
        if (outliner) {
          outlinerObserver = new MutationObserver(sync);
          outlinerObserver.observe(outliner, {
            attributeFilter: ["data-mega-block-focus"],
            attributes: true,
          });
        }
      }
      if (showMarkers && typeof ResizeObserver !== "undefined") {
        resizeObserver = new ResizeObserver(sync);
        resizeObserver.observe(rootElement);
      }
    };

    attachRootObservers(editor.getRootElement());
    sync();

    const unregisterUpdate = editor.registerUpdateListener(sync);
    const unregisterRoot = editor.registerRootListener((nextRoot) => {
      attachRootObservers(nextRoot);
      sync();
    });
    if (showMarkers) window.addEventListener("resize", sync);

    return () => {
      unregisterUpdate();
      unregisterRoot();
      domObserver?.disconnect();
      outlinerObserver?.disconnect();
      resizeObserver?.disconnect();
      if (showMarkers) window.removeEventListener("resize", sync);
    };
  }, [editor, showMarkers, sync]);

  if (!showMarkers) return null;

  return (
    <div data-mega-content="list-index-overlay" ref={overlayRef}>
      {markers.map((marker) => (
        <span
          aria-hidden="true"
          data-block-id={marker.blockId}
          data-mega-content="list-index"
          key={marker.blockId}
          style={{ left: marker.left, top: marker.top }}
        >
          {marker.index}.
        </span>
      ))}
    </div>
  );
}
