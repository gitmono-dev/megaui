// @vitest-environment happy-dom
import * as React from "react";
import { useEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { createHeadlessEditor } from "@lexical/headless";
import { $applyNodeReplacement, $createTextNode, $getRoot, $getSelection, $isRangeSelection, $isTextNode, KEY_ENTER_COMMAND, UNDO_COMMAND, type LexicalEditor } from "lexical";
import { LexicalComposer } from "@lexical/react/LexicalComposer";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { ContentEditable } from "@lexical/react/LexicalContentEditable";
import { LexicalErrorBoundary } from "@lexical/react/LexicalErrorBoundary";
import { RichTextPlugin } from "@lexical/react/LexicalRichTextPlugin";
import { HistoryPlugin } from "@lexical/react/LexicalHistoryPlugin";
import { $createMegaBlock, $createMegaCodeBlock, $createMegaHrBlock, $createMegaTableBlock, $isMegaBlockNode, MEGA_CONTENT_BLOCK_NODES } from "@megaui/content";
import { MegaContentEditor } from "../editor";
import { $createEditorImageNode, EditorImageNode } from "../image-node";
import { $createEditorRefNode, EditorRefNode } from "../nodes";
import { EditorOutlineTableNode } from "../outline-table-node";
import { $getNestedMegaBlocks, $getSelectedMegaBlock } from "../commands";
import { BlockFocusPlugin } from "./block-focus";
import { BlockStructurePlugin } from "./block-structure";

afterEach(cleanup);

function EditorCapture({ onReady }: { onReady: (editor: LexicalEditor) => void }) {
  const [editor] = useLexicalComposerContext();
  useEffect(() => onReady(editor), [editor, onReady]);
  return null;
}

function setup(text: string, { focused = true, child = false } = {}) {
  let editor!: LexicalEditor;
  render(
    <LexicalComposer initialConfig={{
      namespace: "block-focus-test",
      nodes: [...MEGA_CONTENT_BLOCK_NODES],
      onError: (error) => { throw error; },
      editorState: () => {
        const target = $createMegaBlock("text", "target");
        if (text) target.append($createTextNode(text));
        if (child) {
          target.append($createMegaBlock("text", "existing-child").append($createTextNode("Existing child")));
          target.setCollapsed(true);
        }
        $getRoot().append(target, $createMegaBlock("text", "outside"));
      },
    }}>
      <div data-mega-content="outliner">
        <RichTextPlugin contentEditable={<ContentEditable />} placeholder={null} ErrorBoundary={LexicalErrorBoundary} />
      </div>
      <BlockStructurePlugin />
      <BlockFocusPlugin blockId={focused ? "target" : null} onExit={() => {}} />
      <EditorCapture onReady={(ready) => { editor = ready; }} />
    </LexicalComposer>,
  );
  act(() => {
    editor.update(() => {
      const target = $getRoot().getFirstChild();
      if (!$isMegaBlockNode(target)) throw new Error("Expected target block");
      const first = target.getFirstChild();
      if ($isTextNode(first)) first.select(text.length, text.length);
      else target.selectStart();
    }, { discrete: true });
  });
  return editor;
}

async function enter(editor: LexicalEditor) {
  const event = new KeyboardEvent("keydown", { key: "Enter", cancelable: true });
  await act(async () => {
    editor.dispatchCommand(KEY_ENTER_COMMAND, event);
    await Promise.resolve();
  });
  expect(event.defaultPrevented).toBe(true);
}

describe("BlockFocusPlugin Enter", () => {
  it("does not reset the selection when the exit callback changes", async () => {
    let editor!: LexicalEditor;
    const config = {
      namespace: "block-focus-rerender",
      nodes: [...MEGA_CONTENT_BLOCK_NODES],
      onError: (error: Error) => { throw error; },
      editorState: () => { $getRoot().append($createMegaBlock("text", "target").append($createTextNode("Content"))); },
    };
    const view = (exit: () => void) => <LexicalComposer initialConfig={config}>
      <RichTextPlugin contentEditable={<ContentEditable />} placeholder={null} ErrorBoundary={LexicalErrorBoundary} />
      <BlockFocusPlugin blockId="target" onExit={exit} />
      <EditorCapture onReady={ready => { editor = ready; }} />
    </LexicalComposer>;
    const mounted = render(view(() => {}));
    await act(async () => {});
    const input = document.createElement("input"); document.body.append(input); input.focus();
    await act(async () => {});
    const changes = vi.fn();
    const unregister = editor.registerUpdateListener(changes);
    await act(async () => mounted.rerender(view(() => {})));
    expect(changes).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(input);
    unregister(); input.remove();
  });

  it("does not steal focus back after the user selects another control", () => {
    let scheduled: FrameRequestCallback | undefined;
    const frame = vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      scheduled = callback;
      return 1;
    });
    const control = document.createElement("button");
    document.body.append(control);
    try {
      setup("First line");
      control.focus();
      act(() => scheduled?.(0));
      expect(document.activeElement).toBe(control);
    } finally {
      control.remove();
      frame.mockRestore();
    }
  });

  it.each(["First line", ""])("keeps new lines and typing inside a focused leaf (%j)", async (text) => {
    const editor = setup(text);
    await enter(editor);
    editor.getEditorState().read(() => {
      expect($getRoot().getChildren()).toHaveLength(2);
      const target = $getRoot().getFirstChild();
      if (!$isMegaBlockNode(target)) throw new Error("Expected target block");
      const children = $getNestedMegaBlocks(target);
      expect(children).toHaveLength(1);
      expect($getSelectedMegaBlock()).toBe(children[0]);
      expect(editor.getElementByKey(children[0]!.getKey())).toHaveAttribute("data-mega-block-focus", "descendant");
    });

    await enter(editor);
    act(() => {
      editor.update(() => {
        const selection = $getSelection();
        if (!$isRangeSelection(selection)) throw new Error("Expected typing selection");
        selection.insertText("Next line");
      }, { discrete: true });
    });
    editor.getEditorState().read(() => {
      const target = $getRoot().getFirstChild();
      if (!$isMegaBlockNode(target)) throw new Error("Expected target block");
      expect($getRoot().getChildren()).toHaveLength(2);
      const children = $getNestedMegaBlocks(target);
      expect(children).toHaveLength(2);
      expect(children[1]!.getTextContent()).toBe("Next line");
      expect($getSelectedMegaBlock()).toBe(children[1]);
    });
  });

  it("splits the focused root before its existing children and unfolds the new line", async () => {
    const editor = setup("helloworld", { child: true });
    act(() => {
      editor.update(() => {
        const target = $getRoot().getFirstChild();
        if (!$isMegaBlockNode(target)) throw new Error("Expected target block");
        const text = target.getFirstChild();
        if (!$isTextNode(text)) throw new Error("Expected target text");
        text.select(5, 5);
      }, { discrete: true });
    });
    await enter(editor);
    editor.getEditorState().read(() => {
      const target = $getRoot().getFirstChild();
      if (!$isMegaBlockNode(target)) throw new Error("Expected target block");
      expect($getRoot().getChildren()).toHaveLength(2);
      expect(target.getFirstChild()?.getTextContent()).toBe("hello");
      expect(target.getCollapsed()).toBe(false);
      const children = $getNestedMegaBlocks(target);
      expect(children.map((node) => node.getTextContent())).toEqual(["world", "Existing child"]);
      expect(children[1]!.getBlockId()).toBe("existing-child");
      expect($getSelectedMegaBlock()).toBe(children[0]);
    });
  });

  it("keeps ordinary Enter creating siblings when block focus is disabled", async () => {
    const editor = setup("First line", { focused: false });
    await enter(editor);
    editor.getEditorState().read(() => {
      const blocks = $getRoot().getChildren();
      expect(blocks).toHaveLength(3);
      expect($getSelectedMegaBlock()).toBe(blocks[1]);
    });
  });
});

describe("RN-25 focused split", () => {
  it.each([
    ["code", () => $createMegaCodeBlock("codechild001"), "mega-code-block"],
    ["rule", () => $createMegaHrBlock("hrchild00001"), "mega-hr-block"],
    ["table", () => $createMegaTableBlock("tablechild01"), "mega-table-block"],
  ] as const)("RN-25-22 inserts the new block before an existing %s child", async (_name, create, type) => {
    const editor = setup("hello", { child: false });
    act(() => {
      editor.update(() => {
        const target = $getRoot().getFirstChild();
        if (!$isMegaBlockNode(target)) throw new Error("target");
        target.append(create());
        const text = target.getFirstChild();
        if ($isTextNode(text)) text.select(5, 5);
      }, { discrete: true });
    });
    await enter(editor);
    editor.getEditorState().read(() => {
      const target = $getRoot().getFirstChild();
      if (!$isMegaBlockNode(target)) throw new Error("target");
      expect(target.getChildren()[1]?.getType()).toBe("mega-block");
      expect(target.getChildren()[2]?.getType()).toBe(type);
    });
  });

  it("RN-25-23 RN-25-24 keeps formatted text, references, images, and child ids", async () => {
    let editor!: LexicalEditor;
    render(
      <LexicalComposer initialConfig={{
        namespace: "rn25-focus-inline",
        nodes: [...MEGA_CONTENT_BLOCK_NODES, EditorRefNode, EditorImageNode],
        onError: (error) => { throw error; },
        editorState: () => {
          const target = $createMegaBlock("text", "target");
          const text = $createTextNode("helloworld");
          text.toggleFormat("bold");
          const child = $createMegaBlock("text", "childblock01");
          child.append($createTextNode("kept"));
          target.append(text, $createEditorRefNode({ kind: "doc", targetTitle: "Planning", targetId: "doc-1" }), $createEditorImageNode({ src: "https://example.com/a.png", alt: "pic" }), child);
          $getRoot().append(target);
        },
      }}>
        <div data-mega-content="outliner"><RichTextPlugin contentEditable={<ContentEditable />} placeholder={null} ErrorBoundary={LexicalErrorBoundary} /></div>
        <BlockStructurePlugin />
        <BlockFocusPlugin blockId="target" onExit={() => {}} />
        <EditorCapture onReady={(ready) => { editor = ready; }} />
      </LexicalComposer>,
    );
    act(() => {
      editor.update(() => {
        const target = $getRoot().getFirstChild();
        const text = $isMegaBlockNode(target) ? target.getFirstChild() : null;
        if ($isTextNode(text)) text.select(5, 5);
      }, { discrete: true });
    });
    await enter(editor);
    editor.getEditorState().read(() => {
      const target = $getRoot().getFirstChild();
      if (!$isMegaBlockNode(target)) throw new Error("target");
      const created = target.getChildren()[1];
      if (!$isMegaBlockNode(created)) throw new Error("created");
      const bold = created.getFirstChild();
      expect($isTextNode(bold) && bold.hasFormat("bold")).toBe(true);
      expect(created.getChildren().map((node) => node.getType())).toEqual(["text", "mega-ref", "mega-image"]);
      const child = target.getChildren()[2];
      expect($isMegaBlockNode(child) && child.getBlockId()).toBe("childblock01");
    });
  });

  it("RN-25-25 RN-25-26 keeps an outline projection attached to its source", async () => {
    let editor!: LexicalEditor;
    render(
      <LexicalComposer initialConfig={{
        namespace: "rn25-focus-table",
        nodes: [...MEGA_CONTENT_BLOCK_NODES.filter((node) => node.getType() !== "mega-outline-table"), EditorOutlineTableNode],
        onError: (error) => { throw error; },
        editorState: () => {
          const target = $createMegaBlock("text", "target");
          const source = $createMegaBlock("text", "sourceblock1");
          source.append($createTextNode("Alpha"));
          target.append($applyNodeReplacement(new EditorOutlineTableNode("projection01", "sourceblock1")), source);
          $getRoot().append(target);
        },
      }}>
        <div data-mega-content="outliner"><RichTextPlugin contentEditable={<ContentEditable />} placeholder={null} ErrorBoundary={LexicalErrorBoundary} /></div>
        <BlockStructurePlugin />
        <BlockFocusPlugin blockId="target" onExit={() => {}} />
        <EditorCapture onReady={(ready) => { editor = ready; }} />
      </LexicalComposer>,
    );
    act(() => {
      editor.update(() => {
        const target = $getRoot().getFirstChild();
        if ($isMegaBlockNode(target)) target.select(0, 0);
      }, { discrete: true });
    });
    await enter(editor);
    editor.getEditorState().read(() => {
      const target = $getRoot().getFirstChild();
      if (!$isMegaBlockNode(target)) throw new Error("target");
      const children = target.getChildren();
      expect(children.map((node) => node.getType())).toEqual(["mega-block", "mega-outline-table", "mega-block"]);
      expect((children[1] as EditorOutlineTableNode).getBlockId()).toBe("projection01");
      expect((children[1] as EditorOutlineTableNode).getSourceBlockId()).toBe("sourceblock1");
      expect($isMegaBlockNode(children[2]) && children[2].getBlockId()).toBe("sourceblock1");
    });
  });

  it("RN-25-27 shows the source table after a focused split", async () => {
    const seeder = createHeadlessEditor({
      namespace: "rn25-focus-render",
      nodes: [...MEGA_CONTENT_BLOCK_NODES.filter((node) => node.getType() !== "mega-outline-table"), EditorOutlineTableNode],
      onError: (error) => { throw error; },
    });
    seeder.update(() => {
      const target = $createMegaBlock("text", "target");
      const source = $createMegaBlock("text", "sourceblock1", false, false, null, true);
      const row = $createMegaBlock("text", "rowblock0001");
      row.append($createTextNode("Alpha"));
      source.append(row);
      target.append(source);
      $getRoot().append(target);
      target.select(0, 0);
    }, { discrete: true });
    let editor!: LexicalEditor;
    render(
      <MegaContentEditor initialStateJSON={JSON.stringify(seeder.getEditorState().toJSON())} placeholder="" preset="document">
        <BlockFocusPlugin blockId="target" onExit={() => {}} />
        <EditorCapture onReady={(ready) => { editor = ready; }} />
      </MegaContentEditor>,
    );
    await enter(editor);
    expect(document.querySelectorAll("table")).toHaveLength(1);
    expect(document.body.textContent).toContain("Alpha");
  });

  it("RN-25-28 undo restores the focused block", async () => {
    let editor!: LexicalEditor;
    render(
      <LexicalComposer initialConfig={{
        namespace: "rn25-focus-undo",
        nodes: [...MEGA_CONTENT_BLOCK_NODES],
        onError: (error) => { throw error; },
        editorState: () => {
          const target = $createMegaBlock("text", "target");
          target.append($createTextNode("helloworld"), $createMegaBlock("text", "childblock01"));
          $getRoot().append(target);
        },
      }}>
        <HistoryPlugin />
        <div data-mega-content="outliner"><RichTextPlugin contentEditable={<ContentEditable />} placeholder={null} ErrorBoundary={LexicalErrorBoundary} /></div>
        <BlockStructurePlugin />
        <BlockFocusPlugin blockId="target" onExit={() => {}} />
        <EditorCapture onReady={(ready) => { editor = ready; }} />
      </LexicalComposer>,
    );
    act(() => {
      editor.update(() => {
        const target = $getRoot().getFirstChild();
        const text = $isMegaBlockNode(target) ? target.getFirstChild() : null;
        if ($isTextNode(text)) text.select(5, 5);
      }, { discrete: true });
    });
    const before = JSON.stringify(editor.getEditorState().toJSON());
    await enter(editor);
    await act(async () => { editor.dispatchCommand(UNDO_COMMAND, undefined); });
    expect(JSON.stringify(editor.getEditorState().toJSON())).toBe(before);
  });

  it("RN-41-05 focused ordered root with code block first child splits into non-ordered child before the code block", async () => {
    const editor = setup("Focused ordered", { child: false });
    act(() => editor.update(() => {
      const target = $getRoot().getFirstChild();
      if (!$isMegaBlockNode(target)) throw new Error("Expected focused root");
      target.setListKind("ordered");
      const code = $createMegaCodeBlock("codechild001");
      code.append($createTextNode("let x = 1;"));
      const existing = $createMegaBlock("text", "aftercode001");
      existing.append($createTextNode("After code"));
      target.append(code, existing);
      const text = target.getFirstChild();
      if ($isTextNode(text)) text.selectEnd();
    }, { discrete: true }));

    await enter(editor);

    editor.getEditorState().read(() => {
      const target = $getRoot().getFirstChild();
      if (!$isMegaBlockNode(target)) throw new Error("Expected focused root");
      expect(target.getListKind()).toBe("ordered");
      const children = target.getChildren();
      const created = children[1];
      const code = children[2];
      const existing = children[3];
      if (!$isMegaBlockNode(created)) throw new Error("Expected new child block before code block");
      expect(created.getListKind()).toBeNull();
      expect(code?.getType()).toBe("mega-code-block");
      expect((code as { getBlockId?: () => string }).getBlockId?.()).toBe("codechild001");
      expect($isMegaBlockNode(existing) && existing.getBlockId()).toBe("aftercode001");
    });
  });
});
