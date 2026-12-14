import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import {
  COLLABORATION_TAG,
  $getNodeByKey,
  $parseSerializedNode,
  HISTORY_PUSH_TAG,
  type SerializedLexicalNode,
} from "lexical";
import { $findMegaBlockById, $isMegaBlockNode } from "@megaui/content";
import { useMemo, useEffect, type RefObject } from "react";

export function TrackBlockEdits({ ids }: { ids: RefObject<Set<string>> }) {
  const [editor] = useLexicalComposerContext();
  useEffect(
    () =>
      editor.registerUpdateListener(({ editorState, tags, dirtyElements, dirtyLeaves }) => {
        if (tags.has(COLLABORATION_TAG)) return;
        editorState.read(() => {
          for (const key of [
            ...dirtyLeaves,
            ...[...dirtyElements].filter(([, dirty]) => dirty).map(([id]) => id),
          ]) {
            let node = $getNodeByKey(key);
            while (node) {
              if ("getBlockId" in node && typeof node.getBlockId === "function") {
                ids.current.add(node.getBlockId());
                break;
              }
              node = node.getParent();
            }
          }
        });
      }),
    [editor, ids],
  );
  return null;
}

function $blockFingerprint(id: string) {
  const block = $findMegaBlockById(id);
  return (
    block &&
    JSON.stringify([
      block.exportJSON(),
      ...block
        .getChildren()
        .filter((child) => !("getBlockId" in child))
        .map((child) => child.exportJSON()),
    ])
  );
}

export function useBlockTools() {
  const [editor] = useLexicalComposerContext();
  return useMemo(
    () => ({
      fingerprint: (id: string) => editor.getEditorState().read(() => $blockFingerprint(id)),
      restore(id: string, snapshot: SerializedLexicalNode, expected: string | null): boolean {
        let restored = false;
        editor.update(
          () => {
            const block = $findMegaBlockById(id);
            if (
              !block ||
              !editor.isEditable() ||
              snapshot.type !== "mega-block" ||
              $blockFingerprint(id) !== expected
            )
              return;
            const replacement = $parseSerializedNode(snapshot);
            if (!$isMegaBlockNode(replacement) || replacement.getBlockId() !== id) return;
            // Keep the Yjs node and all nested blocks. Move the selection off any
            // inline text that is about to be removed from the editor.
            block.select(0, 0);
            const inlineCount = block
              .getChildren()
              .filter((child) => !("getBlockId" in child)).length;
            const variant = replacement.getVariant();
            block.splice(0, inlineCount, replacement.getChildren());
            block.setVariant(variant);
            block.setListKind(replacement.getListKind());
            block.setCollapsed(replacement.getCollapsed());
            block.select(0, 0);
            restored = true;
          },
          { tag: HISTORY_PUSH_TAG, discrete: true },
        );
        return restored;
      },
      move(
        boardId: string,
        cardId: string,
        fromId: string,
        toId: string,
        before?: string,
      ): boolean {
        let moved = false;
        editor.update(
          () => {
            const board = $findMegaBlockById(boardId);
            const card = $findMegaBlockById(cardId);
            const from = $findMegaBlockById(fromId);
            const to = $findMegaBlockById(toId);
            const target = before ? $findMegaBlockById(before) : null;
            if (
              !editor.isEditable() ||
              !board ||
              !card ||
              !from ||
              !to ||
              !card.getParent()?.is(from) ||
              !from.getParent()?.is(board) ||
              !to.getParent()?.is(board)
            )
              return;
            if (before && (!target?.getParent()?.is(to) || card.is(target))) return;
            if (target) target.insertBefore(card);
            else to.append(card);
            moved = true;
          },
          { tag: HISTORY_PUSH_TAG, discrete: true },
        );
        return moved;
      },
    }),
    [editor],
  );
}
export type BlockTools = ReturnType<typeof useBlockTools>;
