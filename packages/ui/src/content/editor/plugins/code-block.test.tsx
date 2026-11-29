// @vitest-environment happy-dom
import * as React from "react";
import { useEffect } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import {
  $createLineBreakNode,
  $createTabNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  $isTextNode,
  KEY_BACKSPACE_COMMAND,
  KEY_ENTER_COMMAND,
  KEY_TAB_COMMAND,
  type LexicalEditor,
  type LexicalNode,
} from "lexical";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import {
  $createMegaBlock,
  $createMegaCodeBlock,
  $createMegaHrBlock,
  $createRoamMacro,
  $isMegaBlockNode,
  $isMegaCodeBlockNode,
} from "@megaui/content";
import { isBlockId } from "@megaui/core";
import { MegaContentEditor } from "../editor";
import { $createEditorImageNode } from "../image-node";
import { BlockFocusPlugin } from "./block-focus";
import { createEmptyMegaDocumentEditorStateJSON } from "@megaui/content";

afterEach(cleanup);

function EditorCapture({ onReady }: { onReady: (editor: LexicalEditor) => void }): null {
  const [editor] = useLexicalComposerContext();
  useEffect(() => { onReady(editor); }, [editor, onReady]);
  return null;
}

function mount(focusId?: string): LexicalEditor {
  let editor!: LexicalEditor;
  const plugins = (
    <>
      {focusId ? <BlockFocusPlugin blockId={focusId} onExit={() => {}} /> : null}
      <EditorCapture onReady={(ready) => { editor = ready; }} />
    </>
  );
  const editorNode = (
    <MegaContentEditor initialStateJSON={createEmptyMegaDocumentEditorStateJSON()} placeholder="Write" preset="document">
      {plugins}
    </MegaContentEditor>
  );
  render(focusId ? <div data-mega-content="outliner">{editorNode}</div> : editorNode);
  return editor;
}

function edit(editor: LexicalEditor, update: () => void): void {
  act(() => { editor.update(update, { discrete: true }); });
}

async function press(editor: LexicalEditor, key: "Enter" | "Tab" | "Backspace", init: KeyboardEventInit = {}): Promise<void> {
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key, ...init });
  await act(async () => {
    if (key === "Enter") editor.dispatchCommand(KEY_ENTER_COMMAND, event);
    else if (key === "Tab") editor.dispatchCommand(KEY_TAB_COMMAND, event);
    else editor.dispatchCommand(KEY_BACKSPACE_COMMAND, event);
    await Promise.resolve();
  });
}

function typeChar(editor: LexicalEditor, value: string): void {
  act(() => editor.update(() => {
    const selection = $getSelection();
    if (!$isRangeSelection(selection)) throw new Error("Expected a caret");
    selection.insertText(value);
  }, { discrete: true }));
}

function codeText(editor: LexicalEditor): string {
  return editor.getEditorState().read(() => {
    let text = "";
    const visit = (node: LexicalNode) => {
      if ($isMegaCodeBlockNode(node)) text = node.getTextContent();
      if ($isMegaBlockNode(node)) node.getChildren().forEach(visit);
    };
    $getRoot().getChildren().forEach(visit);
    return text;
  });
}

function rootTypes(editor: LexicalEditor): string[] {
  return editor.getEditorState().read(() => $getRoot().getChildren().map((child) => child.getType()));
}

describe("code block keys", () => {
  it("RN-35-01 inserts a newline inside the code block", async () => {
    const results: Array<{ text: string; types: string[] }> = [];
    for (const focused of [false, true]) {
      const editor = mount(focused ? "parent000001" : undefined);
      edit(editor, () => {
        const code = $createMegaCodeBlock("codeblock001");
        const text = $createTextNode("abcd");
        code.append(text);
        const parent = $createMegaBlock("text", "parent000001");
        parent.append($createTextNode("外"), code);
        $getRoot().clear().append(parent);
      });
      edit(editor, () => {
        const parent = $getRoot().getFirstChild();
        const code = $isMegaBlockNode(parent) ? parent.getLastChild() : null;
        const text = $isMegaCodeBlockNode(code) ? code.getFirstChild() : null;
        if (!$isTextNode(text)) throw new Error("missing code text");
        text.select(2, 2);
      });
      await press(editor, "Enter");
      typeChar(editor, "X");
      results.push({ text: codeText(editor), types: rootTypes(editor) });
      cleanup();
    }
    expect(results[0]).toEqual({ text: "ab\nXcd", types: ["mega-block"] });
    expect(results[1]).toEqual({ text: "ab\nXcd", types: ["mega-block"] });
  });

  it("RN-35-02 stays inside a code block that already ends with two line breaks", async () => {
    const editor = mount();
    edit(editor, () => {
      const code = $createMegaCodeBlock("codeblock001");
      code.append($createTextNode("hi"), $createLineBreakNode(), $createLineBreakNode());
      $getRoot().clear().append(code);
      code.select(code.getChildrenSize(), code.getChildrenSize());
    });
    const before = codeText(editor);
    await press(editor, "Enter");
    typeChar(editor, "x");
    expect(codeText(editor)).toBe(`${before}\nx`);
    expect(rootTypes(editor)).toEqual(["mega-code-block"]);
  });

  it("RN-35-03 tab inserts two spaces at the caret", async () => {
    const editor = mount();
    edit(editor, () => {
      const previous = $createMegaBlock("text", "prevblock001");
      previous.append($createTextNode("前"));
      const parent = $createMegaBlock("text", "parent000001");
      const code = $createMegaCodeBlock("codeblock001");
      const text = $createTextNode("abcd");
      code.append(text);
      parent.append(code);
      $getRoot().clear().append(previous, parent);
      text.select(2, 2);
    });
    await press(editor, "Tab");
    typeChar(editor, "X");
    expect(codeText(editor)).toBe("ab  Xcd");
  });

  it("RN-35-14 does not indent the parent block", async () => {
    const editor = mount();
    edit(editor, () => {
      const previous = $createMegaBlock("text", "prevblock001");
      previous.append($createTextNode("前"));
      const parent = $createMegaBlock("text", "parent000001");
      const code = $createMegaCodeBlock("codeblock001");
      const text = $createTextNode("abcd");
      code.append(text);
      parent.append(code);
      $getRoot().clear().append(previous, parent);
      text.select(2, 2);
    });
    await press(editor, "Tab");
    editor.getEditorState().read(() => {
      const children = $getRoot().getChildren();
      expect(children.map((child) => ($isMegaBlockNode(child) ? child.getBlockId() : child.getType()))).toEqual(["prevblock001", "parent000001"]);
      const parent = children[1];
      expect($isMegaBlockNode(parent) && parent.getParent()?.getType()).toBe("root");
    });
  });

  it("RN-35-04 removes one indent unit from the current code line", async () => {
    const lines = [
      { lead: "spaces4" as const, offset: 6, expected: "  abXcd" },
      { lead: "spaces1" as const, offset: 3, expected: "abXcd" },
      { lead: "tab" as const, offset: 3, expected: "abXcd" },
      { lead: "tab-node" as const, offset: 2, expected: "abXcd" },
      { lead: "none" as const, offset: 2, expected: "abXcd" },
    ];
    const seen: string[] = [];
    for (const line of lines) {
      const editor = mount();
      edit(editor, () => {
        const code = $createMegaCodeBlock("codeblock001");
        code.append($createTextNode("keep"), $createLineBreakNode());
        const text = $createTextNode(line.lead === "spaces4" ? "    abcd" : line.lead === "spaces1" ? " abcd" : line.lead === "tab" ? "\tabcd" : "abcd");
        if (line.lead === "tab-node") code.append($createTabNode());
        code.append(text);
        $getRoot().clear().append(code);
        text.select(line.offset, line.offset);
      });
      await press(editor, "Tab", { shiftKey: true });
      typeChar(editor, "X");
      const text = codeText(editor);
      seen.push(text.startsWith("keep\n") ? text.slice("keep\n".length) : text);
      editor.getEditorState().read(() => {
        const code = $getRoot().getFirstChild();
        expect($isMegaCodeBlockNode(code) && code.getBlockId()).toBe("codeblock001");
      });
      cleanup();
    }
    expect(seen).toEqual(lines.map((line) => line.expected));
  });

  it("RN-35-05 opens a sibling text block after Mod+Enter", async () => {
    const results: Array<{ code: string; sibling: string; ids: string[] }> = [];
    for (const focused of [false, true]) {
      const editor = mount(focused ? "parent000001" : undefined);
      edit(editor, () => {
        const code = $createMegaCodeBlock("codeblock001", "ts");
        const text = $createTextNode("abcd");
        code.append(text);
        const parent = $createMegaBlock("text", "parent000001");
        parent.append(code);
        const after = $createMegaBlock("text", "afterblock01");
        after.append($createTextNode("后"));
        $getRoot().clear().append(parent, after);
        text.select(2, 2);
      });
      const beforeAfter = editor.getEditorState().read(() => {
        const last = $getRoot().getLastChild();
        return $isMegaBlockNode(last) ? last.exportJSON() : null;
      });
      await press(editor, "Enter", { metaKey: true });
      typeChar(editor, "Z");
      editor.getEditorState().read(() => {
        const parent = $getRoot().getFirstChild();
        if (!$isMegaBlockNode(parent)) throw new Error("parent");
        const children = parent.getChildren();
        const code = children[0];
        const created = children[1];
        if (!$isMegaCodeBlockNode(code) || !$isMegaBlockNode(created)) throw new Error("pair");
        const ids = [code.getBlockId(), created.getBlockId(), ...$getRoot().getChildren().filter($isMegaBlockNode).map((block) => block.getBlockId())];
        results.push({
          code: `${code.getBlockId()}|${code.getLanguage() ?? ""}|${code.getTextContent()}`,
          sibling: `${created.getType()}|${created.getTextContent()}|${isBlockId(created.getBlockId())}|${new Set(ids).size === ids.length}`,
          ids,
        });
        expect($getRoot().getLastChild()?.exportJSON()).toEqual(beforeAfter);
      });
      cleanup();
    }
    expect(results[0]?.code).toBe("codeblock001|ts|abcd");
    expect(results[1]?.code).toBe("codeblock001|ts|abcd");
    expect(results[0]?.sibling).toBe("mega-block|Z|true|true");
    expect(results[1]?.sibling).toBe("mega-block|Z|true|true");
  });

  it("RN-35-06 moves the caret to a visible text row when an empty code block is removed", async () => {
    const seen: string[] = [];
    const editorFor = (build: () => void) => {
      const editor = mount();
      edit(editor, build);
      return editor;
    };
    const previous = editorFor(() => {
      const folded = $createMegaBlock("text", "folded000001", true);
      folded.append($createTextNode("藏"));
      const prev = $createMegaBlock("text", "prevblock001");
      prev.append($createTextNode("前"), folded);
      const code = $createMegaCodeBlock("emptycode001");
      $getRoot().clear().append(prev, code);
      code.select(0, 0);
    });
    await press(previous, "Backspace");
    typeChar(previous, "X");
    previous.getEditorState().read(() => {
      expect($getRoot().getChildren().some($isMegaCodeBlockNode)).toBe(false);
      const prev = $getRoot().getFirstChild();
      if (!$isMegaBlockNode(prev)) throw new Error("prev");
      const own = prev.getChildren().filter((child) => !$isMegaBlockNode(child)).map((child) => child.getTextContent()).join("");
      const child = prev.getChildren().find($isMegaBlockNode);
      seen.push(`${own}|${child?.getTextContent() ?? ""}|${child?.getCollapsed() ?? false}`);
    });
    cleanup();

    const nested = editorFor(() => {
      const parent = $createMegaBlock("text", "parent000001");
      const code = $createMegaCodeBlock("emptycode001");
      parent.append($createTextNode("父"), code);
      $getRoot().clear().append(parent);
      code.select(0, 0);
    });
    await press(nested, "Backspace");
    typeChar(nested, "X");
    nested.getEditorState().read(() => {
      expect($getRoot().getChildren().some((child) => $isMegaCodeBlockNode(child) || ($isMegaBlockNode(child) && child.getChildren().some($isMegaCodeBlockNode)))).toBe(false);
      const parent = $getRoot().getFirstChild();
      seen.push($isMegaBlockNode(parent) ? parent.getTextContent() : "");
    });
    cleanup();

    const following = editorFor(() => {
      const child = $createMegaBlock("text", "child0000001");
      child.append($createTextNode("内"));
      const next = $createMegaBlock("text", "nextblock0001");
      next.append(child);
      const code = $createMegaCodeBlock("emptycode001");
      $getRoot().clear().append(code, next);
      code.select(0, 0);
    });
    await press(following, "Backspace");
    typeChar(following, "X");
    following.getEditorState().read(() => {
      const next = $getRoot().getFirstChild();
      if (!$isMegaBlockNode(next)) throw new Error("next");
      const own = next.getChildren().filter((child) => !$isMegaBlockNode(child)).map((child) => child.getTextContent()).join("");
      const child = next.getChildren().find($isMegaBlockNode);
      seen.push(`${own}|${child?.getTextContent() ?? ""}|${$getRoot().getChildren().length}`);
    });
    cleanup();

    const between = editorFor(() => {
      const code = $createMegaCodeBlock("emptycode001");
      $getRoot().clear().append($createMegaHrBlock("hrleft000001"), code, $createMegaHrBlock("hrright00001"));
      code.select(0, 0);
    });
    await press(between, "Backspace");
    typeChar(between, "X");
    between.getEditorState().read(() => {
      const children = $getRoot().getChildren();
      const created = children[1];
      const ids = children.flatMap((child) => "getBlockId" in child && typeof child.getBlockId === "function" ? [child.getBlockId()] : []);
      seen.push(`${children.map((child) => child.getType()).join(",")}|${$isMegaBlockNode(created) ? created.getTextContent() : ""}|${ids.every((id) => isBlockId(id))}|${new Set(ids).size === ids.length}`);
    });
    expect(seen).toEqual([
      "前X|藏|true",
      "父X",
      "X|内|1",
      "mega-hr-block,mega-block,mega-hr-block|X|true|true",
    ]);
  });

  it("RN-35-07 leaves a non-empty code block unchanged at its start", async () => {
    const cases = ["todo", "space", "break", "image"] as const;
    for (const kind of cases) {
      const editor = mount();
      edit(editor, () => {
        if (kind === "todo") {
          const parent = $createMegaBlock("text", "todoparent01");
          parent.append($createRoamMacro("{{[[TODO]]}}"));
          const code = $createMegaCodeBlock("codeblock001");
          const text = $createTextNode("abc");
          code.append(text);
          parent.append(code);
          $getRoot().clear().append(parent);
          text.select(0, 0);
          return;
        }
        const code = $createMegaCodeBlock("codeblock001");
        if (kind === "space") code.append($createTextNode(" "));
        if (kind === "break") code.append($createLineBreakNode());
        if (kind === "image") code.append($createEditorImageNode({ src: "https://example.com/a.png", alt: "" }));
        $getRoot().clear().append(code);
        code.select(0, 0);
      });
      const before = editor.getEditorState().toJSON();
      expect(editor.getEditorState().toJSON()).toEqual(before);
      await press(editor, "Backspace");
      expect(editor.getEditorState().toJSON()).toEqual(before);
      cleanup();
    }
  });
});
