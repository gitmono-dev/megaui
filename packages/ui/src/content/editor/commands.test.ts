import { createHeadlessEditor } from "@lexical/headless";
import { $createLinkNode, LinkNode } from "@lexical/link";
import { $applyNodeReplacement, $createLineBreakNode, $createTextNode, $getRoot, $getSelection, $isElementNode, $isRangeSelection, $isTextNode, type LexicalNode } from "lexical";
import { describe, expect, it } from "vitest";
import {
  $createBlockRefNode,
  $createEmbedNode,
  $createMegaBlock,
  $createMegaCodeBlock,
  $createMegaHrBlock,
  $createMegaImageNode,
  $isRoamMacroNode,
  $createMegaTableBlock,
  $createRefNode,
  $createRoamMacro,
  $isMegaBlockNode,
  generateBlockId,
  NODES_CORE,
  type MegaBlockNode,
} from "@megaui/content";
import { EditorOutlineTableNode } from "./outline-table-node";
import {
  $applyMegaBlockMarkdownPrefix,
  $ensureRootMegaBlockTree,
  $getMegaBlockInlineText,
  $getNestedMegaBlocks,
  $getSelectedMegaBlock,
  $indentMegaBlock,
  $insertMegaCodeBlockSibling,
  $insertMegaHrBlockSibling,
  $insertMegaTableBlockSibling,
  $insertNestedMegaListItem,
  $mergeMegaBlockWithPrevious,
  $moveMegaBlockDown,
  $moveMegaBlockUp,
  $outdentMegaBlock,
  $setSelectedMegaBlockVariant,
  $selectFollowingMegaBlock,
  $splitMegaBlockAtSelection,
} from "./commands";

function makeEditor() {
  return createHeadlessEditor({
    namespace: "commands-test",
    nodes: [...NODES_CORE.map((node) => node.getType() === "mega-outline-table" ? EditorOutlineTableNode : node), LinkNode],
    onError: (error) => {
      throw error;
    },
  });
}

/** Builds root = [blockA(text), blockB(text)] and returns their ids. */
function seedTwoRootBlocks(editor: ReturnType<typeof createHeadlessEditor>, textA: string, textB: string) {
  const blockAId = generateBlockId();
  const blockBId = generateBlockId();
  editor.update(
    () => {
      const root = $getRoot();
      const blockA = $createMegaBlock("text", blockAId);
      blockA.append($createTextNode(textA));
      const blockB = $createMegaBlock("text", blockBId);
      blockB.append($createTextNode(textB));
      root.append(blockA, blockB);
    },
    { discrete: true },
  );
  return { blockAId, blockBId };
}

function selectEndOfBlock(editor: ReturnType<typeof createHeadlessEditor>, blockId: string) {
  editor.update(
    () => {
      const found = $getRoot()
        .getChildren()
        .find((node) => $isMegaBlockNode(node) && (node as MegaBlockNode).getBlockId() === blockId);
      (found as MegaBlockNode).selectEnd();
    },
    { discrete: true },
  );
}

describe("$getSelectedMegaBlock / $getMegaBlockInlineText / $getNestedMegaBlocks", () => {
  it("resolves the owning root block from a text selection and reads its inline text", () => {
    const editor = makeEditor();
    const { blockAId } = seedTwoRootBlocks(editor, "hello", "world");
    selectEndOfBlock(editor, blockAId);
    editor.update(
      () => {
        const block = $getSelectedMegaBlock();
        expect(block).not.toBeNull();
        expect(block!.getBlockId()).toBe(blockAId);
        expect($getMegaBlockInlineText(block!)).toBe("hello");
      },
      { discrete: true },
    );
  });

  it("returns null when there is no range selection", () => {
    const editor = makeEditor();
    editor.update(
      () => {
        expect($getSelectedMegaBlock()).toBeNull();
      },
      { discrete: true },
    );
  });

  it("collects direct nested MegaBlockNode children only", () => {
    const editor = makeEditor();
    editor.update(
      () => {
        const parent = $createMegaBlock("text", generateBlockId());
        const child = $createMegaBlock("text", generateBlockId());
        parent.append($createTextNode("parent-text"), child);
        expect($getNestedMegaBlocks(parent)).toHaveLength(1);
        expect($getMegaBlockInlineText(parent)).toBe("parent-text");
      },
      { discrete: true },
    );
  });
});

describe("$selectFollowingMegaBlock", () => {
  it("creates a selected text row and reuses it after the embed macro is committed", () => {
    const editor = makeEditor();
    editor.update(() => {
      const block = $createMegaBlock("text", "media");
      $getRoot().append(block);
      const next = $selectFollowingMegaBlock(block);
      expect($getSelectedMegaBlock()?.getKey()).toBe(next.getKey());
      expect($selectFollowingMegaBlock(block).getKey()).toBe(next.getKey());
      expect($getRoot().getChildrenSize()).toBe(2);
    }, { discrete: true });
  });

  it("preserves an existing populated row and inserts a new one before it", () => {
    const editor = makeEditor();
    editor.update(() => {
      const media = $createMegaBlock("text", "media");
      const existing = $createMegaBlock("text", "existing");
      existing.append($createTextNode("Keep this"));
      $getRoot().append(media, existing);
      const next = $selectFollowingMegaBlock(media);
      expect($getRoot().getChildren().map((node) => node.getKey())).toEqual([media, next, existing].map((node) => node.getKey()));
      expect(existing.getTextContent()).toBe("Keep this");
    }, { discrete: true });
  });
});

describe("$indentMegaBlock / $outdentMegaBlock", () => {
  it("indents a block under its previous sibling and outdents it back out", () => {
    const editor = makeEditor();
    const { blockBId } = seedTwoRootBlocks(editor, "a", "b");
    selectEndOfBlock(editor, blockBId);
    editor.update(
      () => {
        const block = $getSelectedMegaBlock()!;
        expect($indentMegaBlock(block)).toBe(true);
        expect($getRoot().getChildren()).toHaveLength(1);
      },
      { discrete: true },
    );
    editor.update(
      () => {
        const root = $getRoot();
        const [onlyChild] = root.getChildren();
        const nested = $getNestedMegaBlocks(onlyChild as MegaBlockNode)[0]!;
        expect($outdentMegaBlock(nested)).toBe(true);
        expect($getRoot().getChildren()).toHaveLength(2);
      },
      { discrete: true },
    );
  });

  it("fails to indent the first root block (no previous sibling)", () => {
    const editor = makeEditor();
    const { blockAId } = seedTwoRootBlocks(editor, "a", "b");
    selectEndOfBlock(editor, blockAId);
    editor.update(
      () => {
        const block = $getSelectedMegaBlock()!;
        expect($indentMegaBlock(block)).toBe(false);
      },
      { discrete: true },
    );
  });
});

describe("$moveMegaBlockUp / $moveMegaBlockDown", () => {
  it("swaps sibling order", () => {
    const editor = makeEditor();
    const { blockBId } = seedTwoRootBlocks(editor, "a", "b");
    selectEndOfBlock(editor, blockBId);
    editor.update(
      () => {
        const block = $getSelectedMegaBlock()!;
        expect($moveMegaBlockUp(block)).toBe(true);
      },
      { discrete: true },
    );
    editor.getEditorState().read(() => {
      const [first] = $getRoot().getChildren();
      expect((first as MegaBlockNode).getBlockId()).toBe(blockBId);
    });
  });

  it("cannot move the last block down", () => {
    const editor = makeEditor();
    const { blockBId } = seedTwoRootBlocks(editor, "a", "b");
    selectEndOfBlock(editor, blockBId);
    editor.update(
      () => {
        const block = $getSelectedMegaBlock()!;
        expect($moveMegaBlockDown(block)).toBe(false);
      },
      { discrete: true },
    );
  });
});

describe("$splitMegaBlockAtSelection", () => {
  it("splits inline text at the collapsed selection offset into a new sibling block", () => {
    const editor = makeEditor();
    const blockId = generateBlockId();
    editor.update(
      () => {
        const block = $createMegaBlock("text", blockId);
        const text = $createTextNode("helloworld");
        block.append(text);
        $getRoot().append(block);
        text.select(5, 5);
      },
      { discrete: true },
    );
    editor.update(
      () => {
        expect($splitMegaBlockAtSelection()).toBe(true);
      },
      { discrete: true },
    );
    editor.getEditorState().read(() => {
      const children = $getRoot().getChildren();
      expect(children).toHaveLength(2);
      expect($getMegaBlockInlineText(children[0] as MegaBlockNode)).toBe("hello");
      expect($getMegaBlockInlineText(children[1] as MegaBlockNode)).toBe("world");
    });
  });

  it("returns false without a collapsed range selection", () => {
    const editor = makeEditor();
    editor.update(
      () => {
        expect($splitMegaBlockAtSelection()).toBe(false);
      },
      { discrete: true },
    );
  });
});

type NodeJson = { children?: NodeJson[]; [key: string]: unknown };

/** Full node serialization. Lexical 0.53 leaves `children` for the editor-state walk to fill. */
function nodeJson(node: LexicalNode): NodeJson {
  const json = node.exportJSON() as NodeJson;
  if ($isElementNode(node)) {
    json.children = node.getChildren().map((child) => nodeJson(child));
  }
  return json;
}

function at(nodes: readonly LexicalNode[], index: number): LexicalNode {
  const node = nodes[index];
  if (!node) throw new Error(`missing child ${index}`);
  return node;
}

function pair(): [MegaBlockNode, MegaBlockNode] {
  const nodes = $getRoot().getChildren();
  const original = nodes[0];
  const created = nodes[1];
  if (!$isMegaBlockNode(original) || !$isMegaBlockNode(created)) throw new Error("expected two mega blocks");
  return [original, created];
}

function bold(text: string) {
  const node = $createTextNode(text);
  node.toggleFormat("bold");
  return node;
}

describe("RN-25 content-preserving split", () => {
  it("RN-25-02 RN-25-03 moves inline nodes after the cursor and leaves the nested block behind", () => {
    const editor = makeEditor();
    const nestedId = generateBlockId();
    let before: Record<string, NodeJson> = {};
    editor.update(() => {
      const block = $createMegaBlock("text", generateBlockId());
      const head = $createTextNode("前");
      const middle = bold("中间");
      const ref = $createRefNode({ kind: "doc", targetTitle: "Runbook", targetId: "doc-1" });
      const link = $createLinkNode("https://example.com/guide", { target: "_blank", rel: "noopener", title: "Guide" });
      link.append($createTextNode("指南"), bold("手册"));
      const image = $createMegaImageNode({ src: "https://example.com/a.png", alt: "pic" });
      const embed = $createEmbedNode({ targetDocId: "doc-1", targetBlockId: "block-1", label: "My Embed" });
      const line = $createLineBreakNode();
      const blockRef = $createBlockRefNode({ targetDocId: "doc-1", targetBlockId: "block-9", label: "A summary" });
      const tail = $createTextNode("尾");
      const nested = $createMegaBlock("text", nestedId);
      nested.append($createTextNode("child"));
      block.append(head, middle, ref, link, image, embed, line, blockRef, tail, nested);
      $getRoot().append(block);
      before = {
        ref: nodeJson(ref),
        link: nodeJson(link),
        image: nodeJson(image),
        embed: nodeJson(embed),
        line: nodeJson(line),
        blockRef: nodeJson(blockRef),
        tail: nodeJson(tail),
        nested: nodeJson(nested),
        head: nodeJson(head),
      };
      middle.select(1, 1);
    }, { discrete: true });
    editor.update(() => { expect($splitMegaBlockAtSelection()).toBe(true); }, { discrete: true });
    editor.getEditorState().read(() => {
      const [original, created] = pair();
      const next = created.getChildren();
      const moved = at(next, 0);
      expect(next.map((node) => node.getType())).toEqual(["text", "mega-ref", "link", "mega-image", "mega-embed", "linebreak", "mega-block-ref", "text"]);
      expect(moved.getTextContent()).toBe("间");
      expect($isTextNode(moved) && moved.hasFormat("bold")).toBe(true);
      expect(nodeJson(at(next, 1))).toEqual(before.ref);
      expect(nodeJson(at(next, 2))).toEqual(before.link);
      expect(nodeJson(at(next, 3))).toEqual(before.image);
      expect(nodeJson(at(next, 4))).toEqual(before.embed);
      expect(nodeJson(at(next, 5))).toEqual(before.line);
      expect(nodeJson(at(next, 6))).toEqual(before.blockRef);
      expect(nodeJson(at(next, 7))).toEqual(before.tail);
      const kept = original.getChildren();
      const head = at(kept, 0);
      const middle = at(kept, 1);
      const nested = at(kept, 2);
      expect(kept.map((node) => node.getTextContent())).toEqual(["前", "中", "child"]);
      expect($isTextNode(middle) && middle.hasFormat("bold")).toBe(true);
      expect(nodeJson(head)).toEqual(before.head);
      expect($isMegaBlockNode(nested) && nested.getBlockId()).toBe(nestedId);
      expect(nodeJson(nested)).toEqual(before.nested);
    });
  });

  it("RN-25-04 keeps nested blocks on the original block in order", () => {
    const editor = makeEditor();
    const ids = ["nest", "code", "rule", "table", "projection", "source"].map((prefix) => `${prefix}000000`.slice(0, 12)) as [string, string, string, string, string, string];
    editor.update(() => {
      const block = $createMegaBlock("text", "parent000001");
      const text = $createTextNode("hello");
      const nested = $createMegaBlock("text", ids[0]);
      const code = $createMegaCodeBlock(ids[1]);
      const rule = $createMegaHrBlock(ids[2]);
      const table = $createMegaTableBlock(ids[3]);
      const source = $createMegaBlock("text", ids[5]);
      source.append($createTextNode("cell"));
      const projection = $applyNodeReplacement(new EditorOutlineTableNode(ids[4], ids[5]));
      block.append(text, nested, code, rule, table, projection, source);
      $getRoot().append(block);
      text.select(2, 2);
    }, { discrete: true });
    editor.update(() => { expect($splitMegaBlockAtSelection()).toBe(true); }, { discrete: true });
    editor.getEditorState().read(() => {
      const original = $getRoot().getChildren()[0] as MegaBlockNode;
      const kept = original.getChildren().slice(1);
      expect(kept.map((node) => ("getBlockId" in node ? (node as MegaBlockNode).getBlockId() : ""))).toEqual(ids);
    });
  });

  it.each(["{{[[TODO]]}}", "{{[[DONE]]}}"] as const)("RN-25-05 keeps the %s macro on the original block", (macro) => {
    const editor = makeEditor();
    editor.update(() => {
      const block = $createMegaBlock("text", generateBlockId());
      block.append($createRoamMacro(macro), $createTextNode("任务说明"));
      $getRoot().append(block);
      const last = block.getLastChild();
      if (!$isTextNode(last)) throw new Error("expected task text");
      last.select(2, 2);
    }, { discrete: true });
    editor.update(() => { expect($splitMegaBlockAtSelection()).toBe(true); }, { discrete: true });
    editor.getEditorState().read(() => {
      const [original, created] = pair();
      const macroNode = at(original.getChildren(), 0);
      expect($isRoamMacroNode(macroNode) && macroNode.getMacro()).toBe(macro);
      expect(original.getTodoChecked()).toBe(macro === "{{[[DONE]]}}");
      expect(created.getVariant()).toBe("text");
      expect(created.getChildren().map((node) => node.getTextContent())).toEqual(["说明"]);
      expect(created.getChildren().some((node) => node.getType() === "mega-roam-macro")).toBe(false);
    });
  });

  it("RN-25-06 splits a table source at child offset 0 into an empty following block", () => {
    const editor = makeEditor();
    const sourceId = generateBlockId();
    const rowId = generateBlockId();
    editor.update(() => {
      const source = $createMegaBlock("text", sourceId, false, false, null, true);
      const row = $createMegaBlock("text", rowId);
      row.append($createTextNode("cell"));
      source.append(row);
      $getRoot().append(source);
      source.select(0, 0);
    }, { discrete: true });
    editor.update(() => { expect($splitMegaBlockAtSelection()).toBe(true); }, { discrete: true });
    editor.getEditorState().read(() => {
      const [source, created] = pair();
      expect(created.getChildrenSize()).toBe(0);
      expect(created.getVariant()).toBe("text");
      const tableMacro = at(source.getChildren(), 0);
      expect($isRoamMacroNode(tableMacro) && tableMacro.getMacro()).toBe("{{[[table]]}}");
      const row = at(source.getChildren(), 1);
      if (!$isMegaBlockNode(row)) throw new Error("expected row");
      expect(row.getBlockId()).toBe(rowId);
      expect(row.getTextContent()).toBe("cell");
    });
  });

  it("RN-25-07 splits at a block element offset and keeps the nested block", () => {
    const editor = makeEditor();
    const nestedId = generateBlockId();
    editor.update(() => {
      const block = $createMegaBlock("text", generateBlockId());
      const nested = $createMegaBlock("text", nestedId);
      nested.append($createTextNode("child"));
      block.append(
        $createTextNode("甲"),
        $createRefNode({ kind: "doc", targetTitle: "Page", targetId: "doc-2" }),
        $createTextNode("乙"),
        $createBlockRefNode({ targetDocId: "doc-1", targetBlockId: "block-2", label: "ref" }),
        nested,
      );
      $getRoot().append(block);
      block.select(2, 2);
    }, { discrete: true });
    editor.update(() => { expect($splitMegaBlockAtSelection()).toBe(true); }, { discrete: true });
    editor.getEditorState().read(() => {
      const [original, created] = pair();
      expect(original.getChildren().map((node) => node.getTextContent())).toEqual(["甲", "[[Page]]", "child"]);
      const nested = at(original.getChildren(), 2);
      expect($isMegaBlockNode(nested) && nested.getBlockId()).toBe(nestedId);
      expect(created.getChildren().map((node) => node.getTextContent())).toEqual(["乙", "ref"]);
    });
  });

  it.each(["sibling", "child"] as const)("RN-25-08 places the caret at the start of the new block for %s placement", (placement) => {
    const editor = makeEditor();
    editor.update(() => {
      const block = $createMegaBlock("text", generateBlockId());
      const text = $createTextNode("hello");
      const ref = $createRefNode({ kind: "doc", targetTitle: "Page", targetId: "doc-3" });
      const nested = $createMegaBlock("text", generateBlockId());
      block.append(text, ref, nested);
      $getRoot().append(block);
      text.select(2, 2);
    }, { discrete: true });
    editor.update(() => {
      expect($splitMegaBlockAtSelection(placement)).toBe(true);
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) throw new Error("expected a range");
      selection.insertText("甲");
    }, { discrete: true });
    editor.getEditorState().read(() => {
      const root = $getRoot();
      const created = placement === "sibling" ? root.getChildren()[1] as MegaBlockNode : (root.getChildren()[0] as MegaBlockNode).getChildren().find((node) => $isMegaBlockNode(node) && node.getTextContent().startsWith("甲"));
      expect(created?.getTextContent().startsWith("甲")).toBe(true);
      expect(created?.getTextContent()).toContain("llo");
    });
  });
});

describe("$mergeMegaBlockWithPrevious", () => {
  it("merges a root block's text into its previous sibling and removes it", () => {
    const editor = makeEditor();
    const { blockAId } = seedTwoRootBlocks(editor, "hello", "world");
    editor.update(
      () => {
        const [, blockB] = $getRoot().getChildren();
        expect($mergeMegaBlockWithPrevious(blockB as MegaBlockNode)).toBe(true);
      },
      { discrete: true },
    );
    editor.getEditorState().read(() => {
      const children = $getRoot().getChildren();
      expect(children).toHaveLength(1);
      expect((children[0] as MegaBlockNode).getBlockId()).toBe(blockAId);
      expect($getMegaBlockInlineText(children[0] as MegaBlockNode)).toBe("helloworld");
    });
  });

  it("merges a nested block up into its parent when it has no previous sibling", () => {
    const editor = makeEditor();
    editor.update(
      () => {
        const parent = $createMegaBlock("text", generateBlockId());
        parent.append($createTextNode("parent"));
        const child = $createMegaBlock("text", generateBlockId());
        child.append($createTextNode("child"));
        parent.append(child);
        $getRoot().append(parent);
        expect($mergeMegaBlockWithPrevious(child)).toBe(true);
      },
      { discrete: true },
    );
    editor.getEditorState().read(() => {
      const [only] = $getRoot().getChildren();
      expect($getMegaBlockInlineText(only as MegaBlockNode)).toBe("parentchild");
      expect($getNestedMegaBlocks(only as MegaBlockNode)).toHaveLength(0);
    });
  });

  it("returns false for the first root block (nothing to merge into)", () => {
    const editor = makeEditor();
    const { blockAId } = seedTwoRootBlocks(editor, "a", "b");
    editor.update(
      () => {
        const [blockA] = $getRoot().getChildren();
        expect((blockA as MegaBlockNode).getBlockId()).toBe(blockAId);
        expect($mergeMegaBlockWithPrevious(blockA as MegaBlockNode)).toBe(false);
      },
      { discrete: true },
    );
  });
});

describe("$setSelectedMegaBlockVariant / $insertNestedMegaListItem / sibling inserts", () => {
  it("sets the variant and clears todoChecked for non-todo variants", () => {
    const editor = makeEditor();
    const { blockAId } = seedTwoRootBlocks(editor, "a", "b");
    selectEndOfBlock(editor, blockAId);
    editor.update(
      () => {
        const block = $getSelectedMegaBlock()!;
        block.setTodoChecked(true);
        expect($setSelectedMegaBlockVariant("h1")).toBe(true);
        expect(block.getVariant()).toBe("h1");
        expect(block.getTodoChecked()).toBe(false);
      },
      { discrete: true },
    );
  });

  it("RN-05-08 keeps the literal '1. ' prefix on blocks inserted via $insertNestedMegaListItem('ordered')", () => {
    const editor = makeEditor();
    const { blockAId } = seedTwoRootBlocks(editor, "a", "b");
    selectEndOfBlock(editor, blockAId);
    editor.update(
      () => {
        const block = $getSelectedMegaBlock()!;
        expect($insertNestedMegaListItem("ordered")).toBe(true);
        const nested = $getNestedMegaBlocks(block);
        expect(nested).toHaveLength(1);
        expect(nested[0]!.getListKind()).toBe("ordered");
        expect($getMegaBlockInlineText(nested[0]!).startsWith("1. ")).toBe(true);
      },
      { discrete: true },
    );
  });

  it("inserts a nested bullet/ordered list child under the selected block", () => {
    const editor = makeEditor();
    const { blockAId } = seedTwoRootBlocks(editor, "a", "b");
    selectEndOfBlock(editor, blockAId);
    editor.update(
      () => {
        const block = $getSelectedMegaBlock()!;
        expect($insertNestedMegaListItem("ordered")).toBe(true);
        const nested = $getNestedMegaBlocks(block);
        expect(nested).toHaveLength(1);
        expect(nested[0]!.getListKind()).toBe("ordered");
        expect($getMegaBlockInlineText(nested[0]!)).toBe("1. ");
      },
      { discrete: true },
    );
  });

  it("inserts code/table/hr sibling blocks after the selected block", () => {
    const editor = makeEditor();
    const { blockAId } = seedTwoRootBlocks(editor, "a", "b");
    selectEndOfBlock(editor, blockAId);
    editor.update(
      () => {
        expect($insertMegaCodeBlockSibling("ts")).toBe(true);
      },
      { discrete: true },
    );
    editor.getEditorState().read(() => {
      const children = $getRoot().getChildren();
      // [blockA, codeBlock, blockB]
      expect(children).toHaveLength(3);
      expect(children[1]!.getType()).toBe("mega-code-block");
    });

    selectEndOfBlock(editor, blockAId);
    editor.update(
      () => {
        expect($insertMegaTableBlockSibling()).toBe(true);
      },
      { discrete: true },
    );
    editor.getEditorState().read(() => {
      const types = $getRoot()
        .getChildren()
        .map((n) => n.getType());
      expect(types).not.toContain("mega-outline-table");
      expect($getRoot().getChildren().some((node) => $isMegaBlockNode(node) && node.getTableSource())).toBe(true);
      expect(types).toContain("mega-block");
    });

    selectEndOfBlock(editor, blockAId);
    editor.update(
      () => {
        expect($insertMegaHrBlockSibling()).toBe(true);
      },
      { discrete: true },
    );
    editor.getEditorState().read(() => {
      const types = $getRoot()
        .getChildren()
        .map((n) => n.getType());
      expect(types).toContain("mega-hr-block");
    });
  });

  it("returns false for all setters/inserters when nothing is selected", () => {
    const editor = makeEditor();
    editor.update(
      () => {
        expect($setSelectedMegaBlockVariant("quote")).toBe(false);
        expect($insertNestedMegaListItem()).toBe(false);
        expect($insertMegaCodeBlockSibling()).toBe(false);
        expect($insertMegaTableBlockSibling()).toBe(false);
        expect($insertMegaHrBlockSibling()).toBe(false);
      },
      { discrete: true },
    );
  });
});

describe("$ensureRootMegaBlockTree", () => {
  it("seeds a text block when the root is empty", () => {
    const editor = makeEditor();
    editor.update(
      () => {
        $ensureRootMegaBlockTree();
      },
      { discrete: true },
    );
    editor.getEditorState().read(() => {
      const children = $getRoot().getChildren();
      expect(children).toHaveLength(1);
      expect($isMegaBlockNode(children[0])).toBe(true);
    });
  });

  it("is a no-op when the root already has children", () => {
    const editor = makeEditor();
    seedTwoRootBlocks(editor, "a", "b");
    editor.update(
      () => {
        $ensureRootMegaBlockTree();
      },
      { discrete: true },
    );
    editor.getEditorState().read(() => {
      expect($getRoot().getChildren()).toHaveLength(2);
    });
  });
});

describe("$applyMegaBlockMarkdownPrefix", () => {
  const cases: Array<{ input: string; variant: string; strippedText: string; todoChecked?: boolean }> = [
    { input: "# ", variant: "h1", strippedText: "" },
    { input: "## Title", variant: "h2", strippedText: "Title" },
    { input: "### Title", variant: "h3", strippedText: "Title" },
    { input: "> Quote", variant: "quote", strippedText: "Quote" },
    { input: "- [ ] todo", variant: "todo", strippedText: "todo", todoChecked: false },
    { input: "- [x] done", variant: "todo", strippedText: "done", todoChecked: true },
  ];

  for (const testCase of cases) {
    it(`applies "${testCase.input}" as a ${testCase.variant} block`, () => {
      const editor = makeEditor();
      const blockId = generateBlockId();
      editor.update(
        () => {
          const block = $createMegaBlock("text", blockId);
          block.append($createTextNode(testCase.input));
          $getRoot().append(block);
          block.selectEnd();
        },
        { discrete: true },
      );
      editor.update(
        () => {
          expect($applyMegaBlockMarkdownPrefix(false)).toBe(true);
        },
        { discrete: true },
      );
      editor.getEditorState().read(() => {
        const [block] = $getRoot().getChildren();
        expect((block as MegaBlockNode).getVariant()).toBe(testCase.variant);
        expect($getMegaBlockInlineText(block as MegaBlockNode)).toBe(testCase.strippedText);
        if (testCase.todoChecked !== undefined) {
          expect((block as MegaBlockNode).getTodoChecked()).toBe(testCase.todoChecked);
        }
      });
    });
  }

  it("handles the pending-space variant (KEY_SPACE_COMMAND, before the space lands)", () => {
    const editor = makeEditor();
    const blockId = generateBlockId();
    editor.update(
      () => {
        const block = $createMegaBlock("text", blockId);
        block.append($createTextNode("#"));
        $getRoot().append(block);
        block.selectEnd();
      },
      { discrete: true },
    );
    editor.update(
      () => {
        expect($applyMegaBlockMarkdownPrefix(true)).toBe(true);
      },
      { discrete: true },
    );
    editor.getEditorState().read(() => {
      const [block] = $getRoot().getChildren();
      expect((block as MegaBlockNode).getVariant()).toBe("h1");
      expect($getMegaBlockInlineText(block as MegaBlockNode)).toBe("");
    });
  });

  it("returns false for plain text with no markdown prefix", () => {
    const editor = makeEditor();
    const blockId = generateBlockId();
    editor.update(
      () => {
        const block = $createMegaBlock("text", blockId);
        block.append($createTextNode("just text"));
        $getRoot().append(block);
        block.selectEnd();
      },
      { discrete: true },
    );
    editor.update(
      () => {
        expect($applyMegaBlockMarkdownPrefix(false)).toBe(false);
      },
      { discrete: true },
    );
  });

  it("returns false when nothing is selected", () => {
    const editor = makeEditor();
    editor.update(
      () => {
        expect($applyMegaBlockMarkdownPrefix(false)).toBe(false);
      },
      { discrete: true },
    );
  });
});
