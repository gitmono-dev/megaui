/**
 * megaui:libs/react-shared/components/mega/content/plugins/block-refs.tsx@0ff3a9d
 *
 * Ported verbatim; only the `$createBlockRefNode` import moves from the sibling
 * `../nodes/block-ref-node` (chip-less `@megaui/content` class) to `../nodes` (this
 * package's `EditorBlockRefNode`). Visual styling dropped (see `embeds.tsx` header note).
 */
"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  COMMAND_PRIORITY_HIGH,
  $getSelection,
  $createTextNode,
  $isRangeSelection,
  type LexicalEditor,
  type TextNode,
} from "lexical";
import { LexicalTypeaheadMenuPlugin, MenuOption } from "@lexical/react/LexicalTypeaheadMenuPlugin";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { $createMegaBlock, generateBlockId } from "@megaui/content";
import { $getSelectedMegaBlock } from "../commands";
import { $createEditorBlockRefNode } from "../nodes";
import { $megaCodeBlockFromNode } from "./code-block";

export interface BlockRefCandidate {
  targetDocId: string;
  targetBlockId: string;
  label: string;
  /** 「文档 › 路径 › 摘要」display line. */
  detail: string;
  sourcePath?: string;
}

export interface BlockRefsPluginLabels {
  ariaLabel: string;
  empty: string;
  create?:string;
}

export interface BlockRefsPluginProps {
  labels: BlockRefsPluginLabels;
  sourceId?:string;
  search(query: string): Promise<readonly BlockRefCandidate[]>;
}

class BlockRefOption extends MenuOption {
  candidate: BlockRefCandidate;

  constructor(candidate: BlockRefCandidate) {
    super(`${candidate.targetDocId}:${candidate.targetBlockId}`);
    this.candidate = candidate;
  }
}

const TRIGGER_PATTERN = /\(\(([^)]{0,80})$/;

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

/** CE-51: `((` typeahead inserting BlockRefNodes from blocks/search. */
export function BlockRefsPlugin({ labels, search,sourceId }: BlockRefsPluginProps) {
  const [editor] = useLexicalComposerContext();
  const [query, setQuery] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<readonly BlockRefCandidate[]>([]);
  const [sessionId, setSessionId] = useState(0);
  const queryRef = useRef<string | null>(null);
  const requestIdRef = useRef(0);

  const clearMenuState = useCallback(() => {
    requestIdRef.current += 1;
    if (queryRef.current !== null) {
      queryRef.current = null;
      setSessionId((current) => current + 1);
    }
    setQuery(null);
    setCandidates((current) => (current.length === 0 ? current : []));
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

  useEffect(() => {
    if (query === null) {
      requestIdRef.current += 1;
      setCandidates((current) => (current.length === 0 ? current : []));
      return;
    }
    const trimmed = query.trim();
    if (!trimmed) {
      requestIdRef.current += 1;
      setCandidates((current) => (current.length === 0 ? current : []));
      return;
    }
    let cancelled = false;
    const requestId = ++requestIdRef.current;
    void search(trimmed)
      .then((results) => {
        if (!cancelled && requestIdRef.current === requestId) {
          setCandidates(results.slice(0, 8));
        }
      })
      .catch(() => {
        if (!cancelled && requestIdRef.current === requestId) {
          setCandidates((current) => (current.length === 0 ? current : []));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [query, search, sessionId]);

  const options = useMemo(() => candidates.map((candidate) => new BlockRefOption(candidate)), [candidates]);

  const onSelectOption = useCallback(
    (option: BlockRefOption, nodeToRemove: TextNode | null, closeMenu: () => void) => {
      editor.update(() => {
        const refNode = $createEditorBlockRefNode({
          targetDocId: option.candidate.targetDocId,
          targetBlockId: option.candidate.targetBlockId,
          label: option.candidate.label,
          sourcePath: option.candidate.sourcePath,
          status: "ok",
        });
        if (nodeToRemove) {
          nodeToRemove.replace(refNode);
          refNode.selectNext();
        }
      });
      closeMenu();
    },
    [editor],
  );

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
      const nextQuery = found[1] ?? "";
      queryRef.current = nextQuery;
      setQuery(nextQuery);
      return {
        leadOffset: found.index,
        matchingString: nextQuery,
        replaceableString: found[0],
      };
    },
    [clearMenuState],
  );

  return (
    <LexicalTypeaheadMenuPlugin<BlockRefOption>
      commandPriority={COMMAND_PRIORITY_HIGH}
      menuRenderFn={(anchorRef, { selectedIndex, selectOptionAndCleanUp, setHighlightedIndex }) =>
        anchorRef.current && (options.length > 0 || query !== null)
          ? createPortal(
              <ul aria-label={labels.ariaLabel} data-mega-content="block-ref-menu" role="listbox">
                {options.length === 0 ? (
                  <li data-mega-content="block-ref-empty">{labels.empty}</li>
                ) : (
                  options.map((option, index) => (
                    <li
                      aria-selected={selectedIndex === index}
                      data-mega-content="block-ref-option"
                      id={`typeahead-item-${index}`}
                      key={option.key}
                      onClick={() => {
                        setHighlightedIndex(index);
                        selectOptionAndCleanUp(option);
                      }}
                      onPointerMove={(event) => {
                        if (event.movementX === 0 && event.movementY === 0) return;
                        setHighlightedIndex(index);
                      }}
                      onMouseDown={(event) => event.preventDefault()}
                      ref={option.setRefElement}
                      role="option"
                    >
                      <span>{option.candidate.label}</span>
                      {option.candidate.sourcePath && (
                        <small style={{ display: "block" }}>{option.candidate.sourcePath}</small>
                      )}
                    </li>
                  ))
                )}
                {query?.trim() && sourceId && labels.create && (
                  <li>
                    <button
                      type="button"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => {
                        const value = query.trim();
                        editor.update(() => {
                          const block = $getSelectedMegaBlock();
                          const selection = $getSelection();
                          if (
                            !block ||
                            !$isRangeSelection(selection) ||
                            !selection.isCollapsed() ||
                            editor.isComposing()
                          )
                            return;
                          const anchor = selection.anchor;
                          const text = anchor.getNode().getTextContent();
                          const from = anchor.offset - query.length - 2;
                          if (from < 0 || text.slice(from, anchor.offset) !== "((" + query) return;
                          const id = generateBlockId();
                          block.insertAfter(
                            $createMegaBlock("text", id).append($createTextNode(value)),
                          );
                          anchor.set(anchor.key, from, "text");
                          selection.insertNodes([
                            $createEditorBlockRefNode({
                              targetDocId: sourceId,
                              targetBlockId: id,
                              label: value,
                              status: "ok",
                            }),
                          ]);
                        });
                        clearMenuState();
                      }}
                    >
                      {labels.create} · {query.trim()}
                    </button>
                  </li>
                )}
              </ul>,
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
