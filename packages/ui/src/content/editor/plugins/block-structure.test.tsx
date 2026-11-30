// @vitest-environment happy-dom
import * as React from "react";
import { useEffect } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { $createTextNode, $getRoot, $isTextNode, KEY_BACKSPACE_COMMAND, KEY_ENTER_COMMAND, KEY_SPACE_COMMAND, KEY_TAB_COMMAND, type LexicalEditor } from "lexical";
import { LexicalComposer } from "@lexical/react/LexicalComposer";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { ContentEditable } from "@lexical/react/LexicalContentEditable";
import { LexicalErrorBoundary } from "@lexical/react/LexicalErrorBoundary";
import { RichTextPlugin } from "@lexical/react/LexicalRichTextPlugin";
import { $createMegaBlock, $createMegaCodeBlock, $isMegaBlockNode, createEmptyMegaDocumentEditorStateJSON, generateBlockId, MEGA_CONTENT_BLOCK_NODES, type MegaBlockNode } from "@megaui/content";
import { $getMegaBlockInlineText } from "../commands";
import { MegaContentEditor } from "../editor";
import { BlockStructurePlugin } from "./block-structure";
import { $createEditorRefNode, EditorRefNode } from "../nodes";

afterEach(cleanup);

function EditorCapture({ onReady }: { onReady: (editor: LexicalEditor) => void }) {
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    onReady(editor);
  }, [editor, onReady]);
  return null;
}

function Harness({ onReady }: { onReady: (editor: LexicalEditor) => void }) {
  return (
    <LexicalComposer
      initialConfig={{
        namespace: "block-structure-test",
        nodes: [...MEGA_CONTENT_BLOCK_NODES, EditorRefNode],
        onError: (error) => {
          throw error;
        },
      }}
    >
      <RichTextPlugin contentEditable={<ContentEditable />} placeholder={null} ErrorBoundary={LexicalErrorBoundary} />
      <BlockStructurePlugin />
      <EditorCapture onReady={onReady} />
    </LexicalComposer>
  );
}

function seedOneBlock(editor: LexicalEditor, text: string) {
  const blockId = generateBlockId();
  act(() => {
    editor.update(
      () => {
        const root = $getRoot();
        root.clear();
        const block = $createMegaBlock("text", blockId);
        const textNode = $createTextNode(text);
        block.append(textNode);
        root.append(block);
        textNode.select(text.length, text.length);
      },
      { discrete: true },
    );
  });
  return blockId;
}

// Command dispatch may schedule a non-discrete Lexical update; flush a microtask
// inside `act()` before reading the committed editor state.
async function dispatchEnter(editor: LexicalEditor) {
  await act(async () => {
    editor.dispatchCommand(KEY_ENTER_COMMAND, new KeyboardEvent("keydown", { key: "Enter", cancelable: true }));
    await Promise.resolve();
  });
}

async function dispatchTab(editor: LexicalEditor, shiftKey = false) {
  const event = new KeyboardEvent("keydown", { key: "Tab", shiftKey, cancelable: true });
  await act(async () => {
    editor.dispatchCommand(KEY_TAB_COMMAND, event);
    await Promise.resolve();
  });
  return event;
}

async function dispatchBackspace(editor: LexicalEditor) {
  const event = new KeyboardEvent("keydown", { key: "Backspace", cancelable: true });
  await act(async () => {
    editor.dispatchCommand(KEY_BACKSPACE_COMMAND, event);
    await Promise.resolve();
  });
  return event;
}

describe("BlockStructurePlugin", () => {
  it.each(["element", "text"] as const)("Backspace after an inline reference (%s cursor) preserves the row and its neighbors", async (cursor) => {
    let editor!: LexicalEditor;
    render(<Harness onReady={(ready) => (editor = ready)} />);
    const ids = [generateBlockId(), generateBlockId(), generateBlockId()];
    act(() => editor.update(() => {
      const root = $getRoot();
      root.clear();
      const before = $createMegaBlock("text", ids[0]).append($createTextNode("Before"));
      const row = $createMegaBlock("text", ids[1]);
      const tag = $createEditorRefNode({ kind: "doc", notation: "tag", targetTitle: "Planning", targetId: "doc-1" });
      const suffix = $createTextNode(" suffix");
      row.append(tag, suffix);
      const after = $createMegaBlock("text", ids[2]).append($createTextNode("After"));
      root.append(before, row, after);
      if (cursor === "element") row.select(1, 1);
      else suffix.select(0, 0);
    }, { discrete: true }));

    await dispatchBackspace(editor);
    editor.getEditorState().read(() => {
      const rows = $getRoot().getChildren() as MegaBlockNode[];
      expect(rows.map((row) => row.getBlockId())).toEqual(ids);
      expect($getMegaBlockInlineText(rows[0]!)).toBe("Before");
      expect($getMegaBlockInlineText(rows[2]!)).toBe("After");
    });
  });

  it("Backspace at the start of a TODO removes its checkbox without deleting the block or text", async () => {
    let editor!: LexicalEditor;
    render(<Harness onReady={(ready) => (editor = ready)} />);
    seedOneBlock(editor, "Keep this task");

    act(() => {
      editor.update(() => {
        const block = $getRoot().getFirstChild();
        if (!$isMegaBlockNode(block)) throw new Error("Expected a mega block");
        block.setVariant("todo").setTodoChecked(true);
        const textNode = block.getChildren().find($isTextNode);
        if (!$isTextNode(textNode)) throw new Error("Expected task text");
        textNode.select(0, 0);
      }, { discrete: true });
    });

    const event = await dispatchBackspace(editor);
    expect(event.defaultPrevented).toBe(true);
    editor.getEditorState().read(() => {
      const children = $getRoot().getChildren();
      expect(children).toHaveLength(1);
      const block = children[0];
      if (!$isMegaBlockNode(block)) throw new Error("Expected the task block");
      expect(block.getVariant()).toBe("text");
      expect(block.getTodoChecked()).toBe(false);
      expect($getMegaBlockInlineText(block)).toBe("Keep this task");
    });
  });

  it("Backspace converts a nested TODO before the next Backspace merges it", async () => {
    let editor!: LexicalEditor;
    render(<Harness onReady={(ready) => (editor = ready)} />);
    act(() => {
      editor.update(() => {
        const root = $getRoot();
        root.clear();
        const first = $createMegaBlock("text", generateBlockId());
        first.append($createTextNode("Before "));
        const todo = $createMegaBlock("todo", generateBlockId());
        const taskText = $createTextNode("task");
        todo.append(taskText);
        root.append(first, todo);
        taskText.select(0, 0);
      }, { discrete: true });
    });

    await dispatchBackspace(editor);
    editor.getEditorState().read(() => {
      const blocks = $getRoot().getChildren();
      expect(blocks).toHaveLength(2);
      expect((blocks[1] as MegaBlockNode).getVariant()).toBe("text");
    });

    await dispatchBackspace(editor);
    editor.getEditorState().read(() => {
      const blocks = $getRoot().getChildren();
      expect(blocks).toHaveLength(1);
      expect($getMegaBlockInlineText(blocks[0] as MegaBlockNode)).toBe("Before task");
    });
  });

  it("RN-25-01 Enter keeps the bold remainder and the following page reference", async () => {
    let editor!: LexicalEditor;
    render(<Harness onReady={(ready) => { editor = ready; }} />);
    act(() => {
      editor.update(() => {
        const block = $createMegaBlock("text", generateBlockId());
        const text = $createTextNode("helloworld");
        text.toggleFormat("bold");
        const ref = $createEditorRefNode({ kind: "doc", targetTitle: "Planning", targetId: "doc-1" });
        block.append(text, ref);
        $getRoot().clear();
        $getRoot().append(block);
        text.select(5, 5);
      }, { discrete: true });
    });
    await dispatchEnter(editor);
    editor.getEditorState().read(() => {
      const created = $getRoot().getChildren()[1];
      if (!$isMegaBlockNode(created)) throw new Error("expected the new block");
      const tail = created.getChildren()[0];
      const page = created.getChildren()[1];
      expect($isTextNode(tail) && tail.getTextContent() === "world" && tail.hasFormat("bold")).toBe(true);
      expect(page?.getTextContent()).toContain("Planning");
    });
  });

  it("Enter splits the current mega block into two siblings (Roam-style)", async () => {
    let editor!: LexicalEditor;
    render(<Harness onReady={(e) => (editor = e)} />);
    seedOneBlock(editor, "helloworld");

    // Move selection to offset 5 ("hello|world") before splitting.
    act(() => {
      editor.update(
        () => {
          const [block] = $getRoot().getChildren();
          if (!$isMegaBlockNode(block)) throw new Error("Expected a mega block");
          const [textNode] = block.getChildren();
          if (!$isTextNode(textNode)) throw new Error("Expected text in the mega block");
          textNode.select(5, 5);
        },
        { discrete: true },
      );
    });

    await dispatchEnter(editor);

    editor.getEditorState().read(() => {
      const children = $getRoot().getChildren();
      expect(children).toHaveLength(2);
      expect($getMegaBlockInlineText(children[0] as MegaBlockNode)).toBe("hello");
      expect($getMegaBlockInlineText(children[1] as MegaBlockNode)).toBe("world");
    });
  });

  it("Tab indents the selected block under its previous sibling; Shift+Tab outdents it back", async () => {
    let editor!: LexicalEditor;
    render(<Harness onReady={(e) => (editor = e)} />);

    act(() => {
      editor.update(
        () => {
          const root = $getRoot();
          root.clear();
          const blockA = $createMegaBlock("text", generateBlockId());
          blockA.append($createTextNode("a"));
          const blockB = $createMegaBlock("text", generateBlockId());
          const textB = $createTextNode("b");
          blockB.append(textB);
          root.append(blockA, blockB);
          textB.select(1, 1);
        },
        { discrete: true },
      );
    });

    await dispatchTab(editor, false);

    editor.getEditorState().read(() => {
      expect($getRoot().getChildren()).toHaveLength(1);
    });

    const outdentEvent = await dispatchTab(editor, true);

    editor.getEditorState().read(() => {
      expect($getRoot().getChildren()).toHaveLength(2);
    });
    expect(outdentEvent.defaultPrevented).toBe(true);
  });

  it("registers the mega-content invariants so a MegaBlockNode is auto-assigned a blockId", () => {
    let editor!: LexicalEditor;
    render(<Harness onReady={(e) => (editor = e)} />);

    act(() => {
      editor.update(
        () => {
          const root = $getRoot();
          root.clear();
          const block = $createMegaBlock("text", ""); // no blockId
          root.append(block);
        },
        { discrete: true },
      );
    });

    editor.getEditorState().read(() => {
      const [block] = $getRoot().getChildren();
      expect($isMegaBlockNode(block)).toBe(true);
      expect((block as MegaBlockNode).getBlockId()).not.toBe("");
    });
  });

  it("RN-35-13 keeps Tab, Enter, and Backspace on ordinary outline blocks", async () => {
    async function mountOutline(place: "second-start" | "second-middle"): Promise<LexicalEditor> {
      let editor!: LexicalEditor;
      render(
        <MegaContentEditor initialStateJSON={createEmptyMegaDocumentEditorStateJSON()} placeholder="Write" preset="document">
          <EditorCapture onReady={(ready) => { editor = ready; }} />
        </MegaContentEditor>,
      );
      act(() => editor.update(() => {
        const first = $createMegaBlock("text", "firstblock01");
        first.append($createTextNode("Alpha"));
        const second = $createMegaBlock("text", "secondblock1");
        const text = $createTextNode("Beta");
        second.append(text);
        $getRoot().clear().append(first, second);
        text.select(place === "second-start" ? 0 : 2, place === "second-start" ? 0 : 2);
      }, { discrete: true }));
      return editor;
    }
    const tabbed = await mountOutline("second-middle");
    await dispatchTab(tabbed);
    tabbed.getEditorState().read(() => {
      const root = $getRoot().getChildren();
      expect(root).toHaveLength(1);
      const parent = root[0];
      if (!$isMegaBlockNode(parent)) throw new Error("expected the indented parent");
      expect(parent.getBlockId()).toBe("firstblock01");
      const child = parent.getChildren().find($isMegaBlockNode);
      expect(child?.getBlockId()).toBe("secondblock1");
    });
    cleanup();

    const split = await mountOutline("second-middle");
    await dispatchEnter(split);
    split.getEditorState().read(() => {
      const children = $getRoot().getChildren();
      expect(children).toHaveLength(3);
      expect($isMegaBlockNode(children[1]) && children[1].getTextContent()).toBe("Be");
      expect($isMegaBlockNode(children[2]) && children[2].getTextContent()).toBe("ta");
    });
    cleanup();

    const merged = await mountOutline("second-start");
    await dispatchBackspace(merged);
    merged.getEditorState().read(() => {
      const children = $getRoot().getChildren();
      expect(children).toHaveLength(1);
      expect($isMegaBlockNode(children[0]) && children[0].getTextContent()).toBe("AlphaBeta");
    });
  });

  it("RN-26-14 converts plain # prefix before inline code while preserving the inline code text and format", async () => {
    let editor!: LexicalEditor;
    render(
      <MegaContentEditor initialStateJSON={createEmptyMegaDocumentEditorStateJSON()} placeholder="Write" preset="document">
        <EditorCapture onReady={(ready) => { editor = ready; }} />
      </MegaContentEditor>,
    );
    act(() => editor.update(() => {
      const block = $createMegaBlock("text", "prefixblk001");
      const prefix = $createTextNode("# ");
      const code = $createTextNode("x = 1");
      code.toggleFormat("code");
      block.append(prefix, code);
      $getRoot().clear().append(block);
      prefix.select(2, 2);
    }, { discrete: true }));

    const event = new KeyboardEvent("keydown", { key: " ", cancelable: true });
    await act(async () => {
      editor.dispatchCommand(KEY_SPACE_COMMAND, event);
      await Promise.resolve();
    });

    expect(event.defaultPrevented).toBe(true);
    const root = editor.getEditorState().toJSON().root as {
      children: Array<{ variant?: string; children?: Array<{ type: string; text?: string; format?: number }> }>;
    };
    expect(root.children[0]?.variant).toBe("h1");
    expect(root.children[0]?.children).toEqual([
      expect.objectContaining({ type: "text", text: " ", format: 0 }),
      expect.objectContaining({ type: "text", text: "x = 1", format: 16 }),
    ]);
  });

  it("does not trigger Space prefix conversion for non-collapsed selections inside code or after a code prefix", async () => {
    for (const scenario of ["nested-code", "inline-code-prefix"] as const) {
      let editor!: LexicalEditor;
      render(
        <MegaContentEditor initialStateJSON={createEmptyMegaDocumentEditorStateJSON()} placeholder="Write" preset="document">
          <EditorCapture onReady={(ready) => { editor = ready; }} />
        </MegaContentEditor>,
      );
      act(() => editor.update(() => {
        const block = $createMegaBlock("text", "nocovblk0001");
        if (scenario === "nested-code") {
          const code = $createMegaCodeBlock("nestedcode01");
          const codeText = $createTextNode("abcd");
          code.append(codeText);
          block.append($createTextNode("#"), code);
          $getRoot().clear().append(block);
          codeText.select(1, 3);
        } else {
          const codeHash = $createTextNode("#");
          codeHash.toggleFormat("code");
          const tail = $createTextNode(" foo");
          block.append(codeHash, tail);
          $getRoot().clear().append(block);
          tail.select(1, 4);
        }
      }, { discrete: true }));
      const before = editor.getEditorState().toJSON();
      const event = new KeyboardEvent("keydown", { key: " ", cancelable: true });
      await act(async () => {
        editor.dispatchCommand(KEY_SPACE_COMMAND, event);
        await Promise.resolve();
      });
      expect(event.defaultPrevented).toBe(false);
      expect(editor.getEditorState().toJSON()).toEqual(before);
      cleanup();
    }
  });

  it("RN-41-06 Backspace at block start clears ordered before DONE, while bullet still merges with previous block", async () => {
    // 1. Ordered DONE block: first Backspace clears listKind only; DONE status and text stay.
    let doneEditor!: LexicalEditor;
    render(<Harness onReady={(ready) => { doneEditor = ready; }} />);
    act(() => doneEditor.update(() => {
      const done = $createMegaBlock("todo", "orddone00001", false, true, "ordered");
      const text = $createTextNode("Completed task");
      done.append(text);
      $getRoot().clear().append(done);
      text.select(0, 0);
    }, { discrete: true }));

    const doneEvent = await dispatchBackspace(doneEditor);
    expect(doneEvent.defaultPrevented).toBe(true);
    doneEditor.getEditorState().read(() => {
      const children = $getRoot().getChildren();
      expect(children).toHaveLength(1);
      const block = children[0];
      if (!$isMegaBlockNode(block)) throw new Error("Expected DONE block");
      expect(block.getListKind()).toBeNull();
      expect(block.getVariant()).toBe("todo");
      expect(block.getTodoChecked()).toBe(true);
      expect($getMegaBlockInlineText(block)).toBe("Completed task");
    });
    cleanup();

    // 2. Two plain text root blocks where second has listKind="bullet": Backspace merges into first.
    let bulletEditor!: LexicalEditor;
    render(<Harness onReady={(ready) => { bulletEditor = ready; }} />);
    act(() => bulletEditor.update(() => {
      const first = $createMegaBlock("text", "firstblk0001");
      first.append($createTextNode("Before "));
      const bullet = $createMegaBlock("text", "bulletbk0001", false, false, "bullet");
      const text = $createTextNode("bullet item");
      bullet.append(text);
      $getRoot().clear().append(first, bullet);
      text.select(0, 0);
    }, { discrete: true }));

    const bulletEvent = await dispatchBackspace(bulletEditor);
    expect(bulletEvent.defaultPrevented).toBe(true);
    bulletEditor.getEditorState().read(() => {
      const children = $getRoot().getChildren();
      expect(children).toHaveLength(1);
      const merged = children[0];
      if (!$isMegaBlockNode(merged)) throw new Error("Expected merged block");
      expect(merged.getBlockId()).toBe("firstblk0001");
      expect($getMegaBlockInlineText(merged)).toBe("Before bullet item");
    });
  });
});
