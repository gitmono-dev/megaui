"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { LexicalTypeaheadMenuPlugin, MenuOption } from "@lexical/react/LexicalTypeaheadMenuPlugin";
import { $parseSerializedNode, COMMAND_PRIORITY_HIGH } from "lexical";
import { copyIds, copyOutline, outlineTemplates, type Doc } from "@megaui/core";
import { $isMegaBlockNode } from "@megaui/content";
import { $megaCodeBlockFromNode } from "./code-block";
import { $getSelection, $isRangeSelection } from "lexical";

class TemplateOption extends MenuOption {
  constructor(readonly template: ReturnType<typeof outlineTemplates>[number]) {
    super(template.source + ":" + template.nodes[0]!.blockId);
  }
}

export function TemplatesPlugin({
  docId,
  label,
  load,
}: {
  docId: string;
  label: string;
  load: () => Promise<Doc[]>;
}) {
  const [editor] = useLexicalComposerContext();
  const [query, setQuery] = useState<string | null>(null);
  const [options, setOptions] = useState<TemplateOption[]>([]);
  const active = query !== null;
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    void load()
      .then((docs) => {
        if (!cancelled)
          setOptions(outlineTemplates(docs).map((template) => new TemplateOption(template)));
      })
      .catch(() => {
        if (!cancelled) setOptions([]);
      });
    return () => {
      cancelled = true;
      setOptions([]);
    };
  }, [active, load]);
  const matches = options
    .filter((item) => item.template.name.toLowerCase().includes(query?.toLowerCase() ?? ""))
    .slice(0, 10);
  return (
    <LexicalTypeaheadMenuPlugin<TemplateOption>
      options={matches}
      onQueryChange={setQuery}
      commandPriority={COMMAND_PRIORITY_HIGH}
      triggerFn={(text) => {
        const match = /^;;([^;]{0,80})$/.exec(text);
        if (!match || editor.isComposing()) return null;
        const selection = $getSelection();
        if (
          !$isRangeSelection(selection) ||
          selection.hasFormat("code") ||
          $megaCodeBlockFromNode(selection.anchor.getNode())
        )
          return null;
        return { leadOffset: 0, matchingString: match[1]!, replaceableString: text };
      }}
      onSelectOption={({ template }, queryNode, close) => {
        if (!queryNode) return;
        const block = queryNode.getParent();
        if (!$isMegaBlockNode(block)) return;
        const mapping = new Map([
          [template.source, { id: docId, blocks: copyIds(template.nodes) }],
        ]);
        const copies = copyOutline(template.nodes, template.source, mapping);
        queryNode.remove();
        let cursor: import("lexical").LexicalNode = block;
        for (const row of copies) {
          const node = $parseSerializedNode(row);
          cursor.insertAfter(node);
          cursor = node;
        }
        if (!block.getChildrenSize()) block.remove();
        if (cursor.isAttached()) cursor.selectNext();
        close();
      }}
      menuRenderFn={(anchor, { selectedIndex, selectOptionAndCleanUp, setHighlightedIndex }) =>
        anchor.current && active
          ? createPortal(
              <ul data-mega-content="quick-command-menu" aria-label={label} role="listbox">
                {!matches.length && <li>… #mega2/templates</li>}
                {matches.map((item, i) => (
                  <li
                    data-mega-content="quick-command-option"
                    key={item.key}
                    role="option"
                    aria-selected={i === selectedIndex}
                    ref={item.setRefElement}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      selectOptionAndCleanUp(item);
                    }}
                    onPointerMove={() => setHighlightedIndex(i)}
                  >
                    {item.template.name} · {item.template.title}
                  </li>
                ))}
              </ul>,
              anchor.current,
            )
          : null
      }
    />
  );
}
