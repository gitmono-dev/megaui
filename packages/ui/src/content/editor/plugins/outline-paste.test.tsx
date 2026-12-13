// @vitest-environment happy-dom
import * as React from "react";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  $selectAll,
  COLLABORATION_TAG,
  DELETE_CHARACTER_COMMAND,
  KEY_ENTER_COMMAND,
  KEY_TAB_COMMAND,
  PASTE_COMMAND,
  type LexicalEditor,
} from "lexical";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { $createMegaBlock, $createMegaCodeBlock, createEmptyMegaDocumentEditorStateJSON } from "@megaui/content";
import { isBlockId } from "@megaui/core";
import { MegaContentEditor } from "../editor";
import { DocumentEmptyStatePlugin } from "./document-empty-state";

type JsonNode = {
  type: string;
  blockId?: string;
  variant?: string;
  listKind?: string;
  language?: string;
  text?: string;
  format?: number;
  url?: string;
  children?: JsonNode[];
};

function CaptureEditor({ onReady }: { onReady: (editor: LexicalEditor) => void }) {
  const [editor] = useLexicalComposerContext();
  React.useEffect(() => {
    onReady(editor);
  }, [editor, onReady]);
  return null;
}

function makePasteEvent(data: Record<string, string>) {
  const dt = new DataTransfer();
  for (const [k, v] of Object.entries(data)) dt.setData(k, v);
  return new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: dt });
}

function mountDocEditor(initialStateJSON = createEmptyMegaDocumentEditorStateJSON(), onEmptyChange?: (isEmpty: boolean) => void) {
  let editor!: LexicalEditor;
  const rendered = render(
    <div data-mega-content="outliner">
      <MegaContentEditor
        initialStateJSON={initialStateJSON}
        placeholder="Type..."
        preset="document"
      >
        <CaptureEditor onReady={(e) => { editor = e; }} />
        {onEmptyChange ? <DocumentEmptyStatePlugin onEmptyChange={onEmptyChange} /> : null}
      </MegaContentEditor>
    </div>,
  );
  return { editor, ...rendered };
}

function assertValidRootBlocks(rootChildren: JsonNode[]) {
  const allowedRoot = new Set(["mega-block", "mega-code-block", "mega-table-block", "mega-outline-table", "mega-hr-block"]);
  const seenIds = new Set<string>();
  expect(rootChildren.length).toBeGreaterThan(0);
  for (const child of rootChildren) {
    expect(allowedRoot.has(child.type)).toBe(true);
  }
  const walk = (node: JsonNode, depth: number) => {
    expect(depth).toBeLessThanOrEqual(64);
    if (node.blockId !== undefined) {
      expect(isBlockId(node.blockId)).toBe(true);
      expect(seenIds.has(node.blockId)).toBe(false);
      seenIds.add(node.blockId);
    }
    if (node.type === "link" || node.type === "autolink") {
      const parsed = new URL(node.url ?? "");
      expect(["http:", "https:", "mailto:"]).toContain(parsed.protocol);
      expect(parsed.username).toBe("");
      expect(parsed.password).toBe("");
    }
    for (const c of node.children ?? []) walk(c, depth + 1);
  };
  for (const child of rootChildren) walk(child, 1);
}

afterEach(cleanup);

describe("OutlinePastePlugin", () => {
  it("preserves nested MegaBlockNode tree and outliner editing when pasting Roam HTML + plain text", () => {
    const { editor, container } = mountDocEditor();
    let initialBlockId = "";
    act(() => {
      editor.update(() => {
        const first = $getRoot().getFirstChild();
        initialBlockId = (first as unknown as { getBlockId(): string }).getBlockId();
        first?.selectStart();
        editor.dispatchCommand(
          PASTE_COMMAND,
          makePasteEvent({
            "text/plain": "- Top A\n    - Child A1\n        - Grandchild A1a\n    - Child A2\n- Top B",
            "text/html":
              "<ul><li><span>Top A</span><ul><li><span>Child A1</span><ul><li><span>Grandchild A1a</span></li></ul></li><li><span>Child A2</span></li></ul></li><li><span>Top B</span></li></ul>",
          }),
        );
      }, { discrete: true });
    });

    const json = editor.getEditorState().toJSON() as unknown as { root: { children: JsonNode[] } };
    assertValidRootBlocks(json.root.children);
    expect(json.root.children).toHaveLength(2);
    expect(json.root.children[0]?.blockId).toBe(initialBlockId);
    expect(json.root.children[0]?.children?.[0]?.text).toBe("Top A");
    expect(json.root.children[0]?.children?.[1]?.type).toBe("mega-block");
    expect(json.root.children[0]?.children?.[1]?.children?.[0]?.text).toBe("Child A1");
    expect(json.root.children[0]?.children?.[1]?.children?.[1]?.children?.[0]?.text).toBe("Grandchild A1a");
    expect(json.root.children[0]?.children?.[2]?.children?.[0]?.text).toBe("Child A2");
    expect(json.root.children[1]?.children?.[0]?.text).toBe("Top B");

    // No bare root <p> elements remain; outliner bullets and Enter/Tab keep working.
    expect(container.querySelectorAll('[data-mega-content="content-editable"] > p')).toHaveLength(0);
    expect(container.querySelectorAll('[data-mega-block="text"]').length).toBe(5);

    act(() => {
      editor.update(() => {
        editor.dispatchCommand(KEY_ENTER_COMMAND, new KeyboardEvent("keydown", { key: "Enter", cancelable: true }));
      }, { discrete: true });
    });
    const afterEnter = editor.getEditorState().toJSON() as unknown as { root: { children: JsonNode[] } };
    assertValidRootBlocks(afterEnter.root.children);
    expect(afterEnter.root.children).toHaveLength(3);

    act(() => {
      editor.update(() => {
        editor.dispatchCommand(KEY_TAB_COMMAND, new KeyboardEvent("keydown", { key: "Tab", cancelable: true }));
      }, { discrete: true });
    });
    const afterTab = editor.getEditorState().toJSON() as unknown as { root: { children: JsonNode[] } };
    expect(afterTab.root.children).toHaveLength(2);
    expect(afterTab.root.children[1]?.children?.some((c) => c.type === "mega-block")).toBe(true);
  });

  it("handles sibling ul nested lists emitted by Roam/Quill HTML", () => {
    const { editor } = mountDocEditor();
    act(() => {
      editor.update(() => {
        $getRoot().getFirstChild()?.selectStart();
        editor.dispatchCommand(
          PASTE_COMMAND,
          makePasteEvent({
            "text/html": "<ul><li>Parent</li><ul><li>Nested child</li></ul><li>Sibling</li></ul>",
            "text/plain": "- Parent\n    - Nested child\n- Sibling",
          }),
        );
      }, { discrete: true });
    });

    const json = editor.getEditorState().toJSON() as unknown as { root: { children: JsonNode[] } };
    assertValidRootBlocks(json.root.children);
    expect(json.root.children).toHaveLength(2);
    expect(json.root.children[0]?.children?.[0]?.text).toBe("Parent");
    expect(json.root.children[0]?.children?.[1]?.children?.[0]?.text).toBe("Nested child");
    expect(json.root.children[1]?.children?.[0]?.text).toBe("Sibling");
  });

  it("parses Roam plain-text multi-line bullets with relative indentation and continuation lines", () => {
    const { editor } = mountDocEditor();
    act(() => {
      editor.update(() => {
        $getRoot().getFirstChild()?.selectStart();
        editor.dispatchCommand(
          PASTE_COMMAND,
          makePasteEvent({
            "text/plain": "    - Parent\n      continuation line\n        - Child 1\n            - Deep\n    - Second with **literal**",
          }),
        );
      }, { discrete: true });
    });

    const json = editor.getEditorState().toJSON() as unknown as { root: { children: JsonNode[] } };
    assertValidRootBlocks(json.root.children);
    expect(json.root.children).toHaveLength(2);
    expect(json.root.children[0]?.children?.map((c) => c.type)).toEqual(["text", "linebreak", "text", "mega-block"]);
    expect(json.root.children[0]?.children?.[0]?.text).toBe("Parent");
    expect(json.root.children[0]?.children?.[2]?.text).toBe("continuation line");
    expect(json.root.children[0]?.children?.[3]?.children?.[0]?.text).toBe("Child 1");
    expect(json.root.children[0]?.children?.[3]?.children?.[1]?.children?.[0]?.text).toBe("Deep");
    // RN-02: literal markdown syntax is never rewritten on paste.
    expect(json.root.children[1]?.children?.[0]?.text).toBe("Second with **literal**");
    expect(json.root.children[1]?.children?.[0]?.format).toBe(0);
  });

  it("prefers plain-text nesting when HTML flattens Roam bullets into divs", () => {
    const { editor } = mountDocEditor();
    act(() => {
      editor.update(() => {
        $getRoot().getFirstChild()?.selectStart();
        editor.dispatchCommand(
          PASTE_COMMAND,
          makePasteEvent({
            "text/html": "<div>- Parent</div><div>    - Child</div>",
            "text/plain": "- Parent\n    - Child",
          }),
        );
      }, { discrete: true });
    });

    const json = editor.getEditorState().toJSON() as unknown as { root: { children: JsonNode[] } };
    assertValidRootBlocks(json.root.children);
    expect(json.root.children).toHaveLength(1);
    expect(json.root.children[0]?.children?.[0]?.text).toBe("Parent");
    expect(json.root.children[0]?.children?.[1]?.children?.[0]?.text).toBe("Child");
  });

  it("splits plain multi-line text into separate MegaBlockNodes instead of dropping newlines", () => {
    const { editor } = mountDocEditor();
    act(() => {
      editor.update(() => {
        $getRoot().getFirstChild()?.selectStart();
        editor.dispatchCommand(
          PASTE_COMMAND,
          makePasteEvent({
            "text/plain": "First line\n\nSecond line\nThird line",
          }),
        );
      }, { discrete: true });
    });

    const json = editor.getEditorState().toJSON() as unknown as { root: { children: JsonNode[] } };
    assertValidRootBlocks(json.root.children);
    expect(json.root.children.map((b) => b.children?.[0]?.text)).toEqual(["First line", "Second line", "Third line"]);
  });

  it("converts rich HTML blocks while downgrading unsafe/relative links to plain text", () => {
    const { editor } = mountDocEditor();
    act(() => {
      editor.update(() => {
        $getRoot().getFirstChild()?.selectStart();
        editor.dispatchCommand(
          PASTE_COMMAND,
          makePasteEvent({
            "text/html":
              '<h1>Title</h1><p><strong>Bold</strong> and <a href="https://example.com/doc">Safe</a> and <a href="/relative">Rel</a></p><blockquote>Quote</blockquote><ol><li>Step one</li><li>Step two</li></ol><pre><code class="language-ts">const x = 1;</code></pre>',
            "text/plain": "Title\nBold and Safe and Rel\nQuote\nStep one\nStep two\nconst x = 1;",
          }),
        );
      }, { discrete: true });
    });

    const json = editor.getEditorState().toJSON() as unknown as { root: { children: JsonNode[] } };
    assertValidRootBlocks(json.root.children);
    expect(json.root.children[0]?.variant).toBe("h1");
    expect(json.root.children[1]?.children).toEqual([
      expect.objectContaining({ type: "text", text: "Bold", format: 1 }),
      expect.objectContaining({ type: "text", text: " and " }),
      expect.objectContaining({ type: "link", url: "https://example.com/doc" }),
      expect.objectContaining({ type: "text", text: " and Rel" }),
    ]);
    expect(json.root.children[2]?.variant).toBe("quote");
    expect(json.root.children[3]?.listKind).toBe("ordered");
    expect(json.root.children[4]?.listKind).toBe("ordered");
    expect(json.root.children[5]).toMatchObject({ type: "mega-code-block", language: "ts" });
  });

  it("splits trailing inline text cleanly when pasting multi-line content into the middle of a block", () => {
    const { editor } = mountDocEditor();
    act(() => {
      editor.update(() => {
        const first = $getRoot().getFirstChild();
        if (first && "append" in first) {
          const text = $createTextNode("HelloWorld");
          (first as unknown as { append: (...n: unknown[]) => void }).append(text);
          text.select(5, 5);
        }
        editor.dispatchCommand(
          PASTE_COMMAND,
          makePasteEvent({ "text/plain": "- One\n- Two" }),
        );
      }, { discrete: true });
    });

    const json = editor.getEditorState().toJSON() as unknown as { root: { children: JsonNode[] } };
    assertValidRootBlocks(json.root.children);
    expect(json.root.children).toHaveLength(2);
    expect(json.root.children[0]?.children?.map((c) => c.text).join("")).toBe("HelloOne");
    expect(json.root.children[1]?.children?.map((c) => c.text).join("")).toBe("TwoWorld");
  });

  it("restores default MegaBlockNode edit mode after select-all delete and repairs root paragraphs", () => {
    const emptyStates: boolean[] = [];
    const { editor } = mountDocEditor(createEmptyMegaDocumentEditorStateJSON(), (isEmpty) => emptyStates.push(isEmpty));

    act(() => {
      editor.update(() => {
        const first = $getRoot().getFirstChild();
        if (first && "append" in first) (first as unknown as { append: (...n: unknown[]) => void }).append($createTextNode("Hello"));
      }, { discrete: true });
    });
    expect(emptyStates.at(-1)).toBe(false);

    act(() => {
      editor.update(() => {
        $selectAll();
        editor.dispatchCommand(DELETE_CHARACTER_COMMAND, true);
      }, { discrete: true });
    });

    const afterDelete = editor.getEditorState().toJSON() as unknown as { root: { children: JsonNode[] } };
    assertValidRootBlocks(afterDelete.root.children);
    expect(afterDelete.root.children).toHaveLength(1);
    expect(afterDelete.root.children[0]?.type).toBe("mega-block");
    expect(emptyStates.at(-1)).toBe(true);

    // Caret stays inside the restored MegaBlockNode so typing & Enter keep working immediately.
    editor.getEditorState().read(() => {
      const sel = $getSelection();
      expect($isRangeSelection(sel)).toBe(true);
      if ($isRangeSelection(sel)) {
        expect(sel.anchor.getNode().getType()).toBe("mega-block");
      }
    });

    // A root ParagraphNode arriving via collaboration sync (e.g. legacy IndexedDB/Yjs state) is auto-repaired.
    act(() => {
      editor.update(() => {
        $getRoot().clear().append($createParagraphNode().append($createTextNode("Recovered")));
      }, { discrete: true, tag: COLLABORATION_TAG });
    });
    const repaired = editor.getEditorState().toJSON() as unknown as { root: { children: JsonNode[] } };
    assertValidRootBlocks(repaired.root.children);
    expect(repaired.root.children[0]?.children?.[0]?.text).toBe("Recovered");
  });

  it("pastes Markdown with an inner code fence as one editable code leaf", () => {
    const { editor } = mountDocEditor();
    const lines = ["```rust", "fn main() {", "    // [[literal]]", "}", "```"];
    act(() => {
      editor.update(() => {
        $getRoot().getFirstChild()?.selectStart();
        const source = ["````markdown", ...lines, "````"].join("\n");
        editor.dispatchCommand(PASTE_COMMAND, makePasteEvent({ "text/plain": source }));
      }, { discrete: true });
    });
    const { root } = editor.getEditorState().toJSON() as unknown as { root: { children: JsonNode[] } };
    expect(root.children).toMatchObject([{ type: "mega-code-block", language: "markdown", fenceLength: 4 }]);
    expect(root.children[0]?.children?.map((node) => node.text ?? "\n").join("")).toBe(lines.join("\n"));
  });

  it("keeps single-line plain text and code-block paste intact", () => {
    const { editor } = mountDocEditor();
    act(() => {
      editor.update(() => {
        const first = $getRoot().getFirstChild();
        if (first && "append" in first) {
          const text = $createTextNode("run ");
          (first as unknown as { append: (...n: unknown[]) => void }).append(text);
          text.select(4, 4);
        }
        editor.dispatchCommand(PASTE_COMMAND, makePasteEvent({ "text/plain": "- flag" }));
      }, { discrete: true });
    });
    const singleLine = editor.getEditorState().toJSON() as unknown as { root: { children: JsonNode[] } };
    expect(singleLine.root.children[0]?.children?.map((c) => c.text).join("")).toBe("run - flag");

    act(() => {
      editor.update(() => {
        const code = $createMegaCodeBlock("codeblk00001", "bash");
        const txt = $createTextNode("a");
        code.append(txt);
        $getRoot().clear().append(code);
        txt.select(1, 1);
      }, { discrete: true });
    });
    act(() => {
      editor.update(() => {
        editor.dispatchCommand(PASTE_COMMAND, makePasteEvent({ "text/plain": "\n- not a bullet" }));
      }, { discrete: true });
    });
    const codeJson = editor.getEditorState().toJSON() as unknown as { root: { children: JsonNode[] } };
    expect(codeJson.root.children).toHaveLength(1);
    expect(codeJson.root.children[0]?.type).toBe("mega-code-block");
    expect(codeJson.root.children[0]?.children?.map((c) => c.text ?? "\n").join("")).toBe("a\n- not a bullet");
  });

  it("caps deeply nested pasted outlines within server validation depth limits", () => {
    const { editor } = mountDocEditor();
    const lines = Array.from({ length: 45 }, (_, i) => `${"    ".repeat(i)}- Level ${i}`).join("\n");
    act(() => {
      editor.update(() => {
        $getRoot().getFirstChild()?.selectStart();
        editor.dispatchCommand(PASTE_COMMAND, makePasteEvent({ "text/plain": lines }));
      }, { discrete: true });
    });
    const json = editor.getEditorState().toJSON() as unknown as { root: { children: JsonNode[] } };
    assertValidRootBlocks(json.root.children);
  });

  it("keeps pasted sibling items inside a focused block subtree", () => {
    const { editor, container } = mountDocEditor();
    let focusedId = "";
    act(() => {
      editor.update(() => {
        const block = $createMegaBlock("text", "focusblk0001");
        focusedId = block.getBlockId();
        $getRoot().clear().append(block);
        block.selectStart();
      }, { discrete: true });
    });
    const outliner = container.querySelector<HTMLElement>('[data-mega-content="outliner"]');
    if (outliner) outliner.dataset.megaBlockFocus = focusedId;

    act(() => {
      editor.update(() => {
        editor.dispatchCommand(PASTE_COMMAND, makePasteEvent({ "text/plain": "- First\n- Second" }));
      }, { discrete: true });
    });

    const json = editor.getEditorState().toJSON() as unknown as { root: { children: JsonNode[] } };
    assertValidRootBlocks(json.root.children);
    expect(json.root.children).toHaveLength(1);
    expect(json.root.children[0]?.blockId).toBe(focusedId);
    expect(json.root.children[0]?.children?.[0]?.text).toBe("First");
    expect(json.root.children[0]?.children?.[1]?.children?.[0]?.text).toBe("Second");
  });
});
