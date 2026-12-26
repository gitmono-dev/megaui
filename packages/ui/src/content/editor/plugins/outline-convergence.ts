import {
  $getRoot,
  $isElementNode,
  COLLABORATION_TAG,
  type LexicalEditor,
  type LexicalNode,
} from "lexical";
import {
  $isMegaBlockNode,
  $isMegaCodeBlockNode,
  $isMegaHrBlockNode,
  $isMegaTableBlockNode,
  $isMegaOutlineTableNode,
  generateBlockId,
} from "@megaui/content";

function identified(node: LexicalNode) {
  return (
    $isMegaBlockNode(node) ||
    $isMegaCodeBlockNode(node) ||
    $isMegaHrBlockNode(node) ||
    $isMegaTableBlockNode(node) ||
    $isMegaOutlineTableNode(node)
  );
}

function fingerprint(node: LexicalNode): unknown {
  return [node.exportJSON(), $isElementNode(node) ? node.getChildren().map(fingerprint) : []];
}

// A concurrent Yjs reparent can materialize the same subtree twice. Both
// replicas see the same document order. Keep the first identity, preserving
// any independently edited version as a separate block.
export function registerOutlineConvergence(editor: LexicalEditor) {
  return editor.registerUpdateListener(({ tags, editorState }) => {
    if (!tags.has(COLLABORATION_TAG)) return;
    const duplicates = editorState.read(() => {
      const ids = new Set<string>();
      function visit(node: LexicalNode): boolean {
        if (identified(node)) {
          const id = node.getBlockId();
          if (id && ids.has(id)) return true;
          if (id) ids.add(id);
        }
        return $isElementNode(node) && node.getChildren().some(visit);
      }
      return visit($getRoot());
    });
    if (!duplicates) return;
    editor.update(() => {
      const seen = new Map<string, LexicalNode>();
      function fix(node: LexicalNode, copy = false) {
        if (identified(node)) {
          const id = node.getBlockId();
          const prior = seen.get(id);
          if (
            prior &&
            !copy &&
            JSON.stringify(fingerprint(prior)) === JSON.stringify(fingerprint(node))
          ) {
            node.remove();
            return;
          }
          if (copy || prior) {
            node.setBlockId(generateBlockId());
            copy = true;
          }
          seen.set(node.getBlockId(), node);
        }
        if ($isElementNode(node)) for (const child of node.getChildren()) fix(child, copy);
      }
      fix($getRoot());
    });
  });
}
