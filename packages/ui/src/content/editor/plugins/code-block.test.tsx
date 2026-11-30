// @vitest-environment happy-dom
import * as React from "react";
import { useEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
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
  PASTE_COMMAND,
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
  createEmptyMegaDocumentEditorStateJSON,
} from "@megaui/content";
import { isBlockId } from "@megaui/core";
import { MegaContentEditor } from "../editor";
import { $createEditorImageNode } from "../image-node";
import { BlockEmbedPastePlugin } from "./block-embed-paste";
import { BlockFocusPlugin } from "./block-focus";
import { BlockReferenceSyntaxPlugin } from "./block-reference-syntax";
import { CompletedPageReferencesPlugin } from "./completed-page-references";
import { ImagePlugin, type ImagePluginLabels } from "./images";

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

const IMAGE_LABELS: ImagePluginLabels = {
  dialog: "Insert image",
  url: "URL",
  alt: "Alt",
  file: "File",
  insert: "Insert",
  cancel: "Cancel",
  invalid: "Invalid",
  uploading: "Uploading",
};

interface SerializedNodeLike {
  type?: string;
  text?: string;
  format?: number | string;
  blockId?: string;
  variant?: string;
  todoChecked?: boolean;
  children?: SerializedNodeLike[];
}

function collectNodes(root: SerializedNodeLike): SerializedNodeLike[] {
  return [root, ...(root.children ?? []).flatMap(collectNodes)];
}

function findBlockById(root: SerializedNodeLike, blockId: string): SerializedNodeLike | undefined {
  return collectNodes(root).find((node) => node.blockId === blockId);
}

function serializedDoc(children: readonly object[]): string {
  return JSON.stringify({
    root: { children, direction: null, format: "", indent: 0, type: "root", version: 1 },
  });
}

function textJson(text: string, format = 0) {
  return { detail: 0, format, mode: "normal", style: "", text, type: "text", version: 1 };
}

function blockJson(blockId: string, children: readonly object[]) {
  return {
    blockId,
    children,
    collapsed: false,
    direction: null,
    format: "",
    indent: 0,
    todoChecked: false,
    type: "mega-block",
    variant: "text",
    version: 1,
  };
}

function codeBlockJson(blockId: string, children: readonly object[]) {
  return {
    blockId,
    children,
    direction: null,
    format: "",
    indent: 0,
    language: "",
    type: "mega-code-block",
    version: 1,
  };
}

function mountDocumentPlugins(options: {
  initialStateJSON?: string;
  onAutoSave?: (bodyJSON: string) => void;
} = {}) {
  let editor!: LexicalEditor;
  const view = render(
    <MegaContentEditor
      initialStateJSON={options.initialStateJSON ?? createEmptyMegaDocumentEditorStateJSON()}
      onAutoSave={options.onAutoSave}
      placeholder="Write"
      preset="document"
    >
      <CompletedPageReferencesPlugin
        createPage={async (title) => ({ kind: "doc", targetId: `doc_${title}`, targetTitle: title })}
        onCreateError={() => {}}
        onNavigate={() => {}}
      />
      <BlockReferenceSyntaxPlugin
        currentDocId="doc-current"
        resolve={async (blockId, docHint) => ({
          targetDocId: docHint || "doc-source",
          targetBlockId: blockId,
          label: "Resolved block",
          status: "ok",
        })}
      />
      <BlockEmbedPastePlugin
        currentDocId="doc-current"
        resolve={async (target) => ({
          targetDocId: "doc-source",
          targetBlockId: target.kind === "block" ? target.blockId : "targetblk001",
        })}
      />
      <ImagePlugin labels={IMAGE_LABELS} onError={() => {}} upload={async () => "https://example.com/u.png"} />
      <EditorCapture onReady={(ready) => { editor = ready; }} />
    </MegaContentEditor>,
  );
  return { ...view, editor };
}

function makePasteEvent(data: {
  plain?: string;
  html?: string;
  lexical?: string;
  files?: File[];
}): ClipboardEvent {
  const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true });
  const files = data.files ?? [];
  const types: string[] = [];
  if (data.plain !== undefined) types.push("text/plain");
  if (data.html !== undefined) types.push("text/html");
  if (data.lexical !== undefined) types.push("application/x-lexical-editor");
  Object.defineProperty(event, "clipboardData", {
    value: {
      files,
      types,
      getData: (type: string) => {
        if (type === "text/plain" || type === "text") return data.plain ?? "";
        if (type === "text/html") return data.html ?? "";
        if (type === "application/x-lexical-editor") return data.lexical ?? "";
        return "";
      },
    },
  });
  return event;
}

function sameNamespaceLexicalPayload(text: string): string {
  return JSON.stringify({
    namespace: "mega-content-editor-document",
    nodes: [blockJson("pastedblk001", [textJson(text, 1)])],
  });
}

function typeCharsOneByOne(editor: LexicalEditor, value: string): void {
  for (const ch of value) {
    edit(editor, () => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) throw new Error("Expected a caret");
      selection.insertText(ch);
    });
    edit(editor, () => {});
  }
}

async function flushMicrotasks(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe("RN-26 code literal protection", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("RN-26-01 keeps saved [[title]] literal in a code block across reload and autosave", async () => {
    vi.useFakeTimers();
    const initialCodeText = textJson("[[标题]]", 0);
    const initial = serializedDoc([
      codeBlockJson("codeblock001", [initialCodeText]),
      blockJson("markerblk001", [textJson("note")]),
    ]);
    const saves: string[] = [];
    const { editor, unmount } = mountDocumentPlugins({
      initialStateJSON: initial,
      onAutoSave: (body) => saves.push(body),
    });

    edit(editor, () => {
      const target = $getRoot().getLastChild();
      if (!$isMegaBlockNode(target)) throw new Error("expected marker block");
      const text = target.getFirstChild();
      if (!$isTextNode(text)) throw new Error("expected marker text");
      text.select(text.getTextContentSize(), text.getTextContentSize());
    });
    typeChar(editor, " MARK_RN2601");

    act(() => {
      vi.advanceTimersByTime(2_100);
    });
    const savesBeforeUnmount = [...saves];
    const editorSnapshot = editor.getEditorState().toJSON() as { root: SerializedNodeLike };
    unmount();

    expect(savesBeforeUnmount.length).toBeGreaterThan(0);
    const parsedSaves = [...saves, JSON.stringify(editorSnapshot)].map((raw) => JSON.parse(raw) as { root: SerializedNodeLike });
    for (const snapshot of parsedSaves) {
      const all = collectNodes(snapshot.root);
      expect(all.some((node) => node.type === "mega-ref")).toBe(false);
      const code = findBlockById(snapshot.root, "codeblock001");
      expect(code?.children).toHaveLength(1);
      const node = code?.children?.[0];
      expect({ type: node?.type, text: node?.text, format: node?.format }).toEqual({
        type: initialCodeText.type,
        text: initialCodeText.text,
        format: initialCodeText.format,
      });
    }
    expect(
      savesBeforeUnmount.some((raw) => {
        const parsed = JSON.parse(raw) as { root: SerializedNodeLike };
        const markerBlock = findBlockById(parsed.root, "markerblk001");
        return (markerBlock?.children ?? []).some((child) => child.text?.includes("MARK_RN2601"));
      }),
    ).toBe(true);
  });

  it("RN-26-02 converts ordinary [[title]] to a page reference node", async () => {
    const initial = serializedDoc([blockJson("plainblk0001", [textJson("[[标题]]", 0)])]);
    const { editor } = mountDocumentPlugins({ initialStateJSON: initial });
    await flushMicrotasks();
    const root = editor.getEditorState().toJSON().root as SerializedNodeLike;
    const refs = collectNodes(root).filter((node) => node.type === "mega-ref");
    expect(refs).toHaveLength(1);
  });

  it("RN-26-04 keeps all 10 syntax forms literal inside a code block", async () => {
    const typedCases = [
      "((abcdefghijkl))",
      "{{embed: ((abcdefghijkl))}}",
      "![alt](https://example.com/pic.png)",
      "**x**",
      "__x__",
      "^^x^^",
      "~~x~~",
      "`x`",
    ];
    for (const literal of typedCases) {
      const { editor } = mountDocumentPlugins({
        initialStateJSON: serializedDoc([codeBlockJson("codeblock001", [])]),
      });
      edit(editor, () => {
        const code = $getRoot().getFirstChild();
        if (!$isMegaCodeBlockNode(code)) throw new Error("expected code block");
        code.select(0, 0);
      });
      typeCharsOneByOne(editor, literal);
      await flushMicrotasks();
      const root = editor.getEditorState().toJSON().root as SerializedNodeLike;
      expect(root.children).toHaveLength(1);
      const code = findBlockById(root, "codeblock001");
      expect(code?.children).toHaveLength(1);
      expect(code?.children?.[0]).toMatchObject({ type: "text", text: literal, format: 0 });
      cleanup();
    }

    for (const address of ["https://example.com/path", "user@example.com"]) {
      const { editor } = mountDocumentPlugins({
        initialStateJSON: serializedDoc([codeBlockJson("codeblock001", [textJson(address, 0)])]),
      });
      await flushMicrotasks();
      const root = editor.getEditorState().toJSON().root as SerializedNodeLike;
      expect(root.children).toHaveLength(1);
      const code = findBlockById(root, "codeblock001");
      expect(code?.children).toHaveLength(1);
      expect(code?.children?.[0]).toMatchObject({ type: "text", text: address, format: 0 });
      cleanup();
    }
  });

  it("RN-26-05 keeps all 7 syntax forms literal when formatted as inline code", async () => {
    const cases = [
      "![alt](https://example.com/pic.png)",
      "{{[[table]]}}",
      "{{[[DONE]]}}",
      "((abcdefghijkl))",
      "{{embed: ((abcdefghijkl))}}",
      "https://example.com/path",
      "user@example.com",
    ];
    for (const literal of cases) {
      const { editor } = mountDocumentPlugins({
        initialStateJSON: serializedDoc([blockJson("inlineblk001", [textJson(literal, 16)])]),
      });
      await flushMicrotasks();
      const root = editor.getEditorState().toJSON().root as SerializedNodeLike;
      expect(root.children).toHaveLength(1);
      const block = findBlockById(root, "inlineblk001") as (SerializedNodeLike & { tableSource?: boolean }) | null;
      expect(block?.variant).toBe("text");
      expect(Boolean(block?.todoChecked)).toBe(false);
      expect(Boolean(block?.tableSource)).toBe(false);
      expect(block?.children).toHaveLength(1);
      expect(block?.children?.[0]).toMatchObject({ type: "text", text: literal, format: 16 });
      cleanup();
    }
  });

  it("RN-26-06 pastes plain text into a nested code block and blocks rich-only payloads", async () => {
    const plainCases = [
      "((abcdefghijkl))",
      "{{embed: ((abcdefghijkl))}}",
      "![alt](https://example.com/pic.png)",
      "  keep  spaces\n  next line  ",
    ];
    for (const plain of plainCases) {
      const { editor } = mountDocumentPlugins({
        initialStateJSON: serializedDoc([
          blockJson("outerblk0001", [
            textJson("outer "),
            codeBlockJson("nestedcode01", [textJson("ab")]),
          ]),
        ]),
      });
      edit(editor, () => {
        const outer = $getRoot().getFirstChild();
        if (!$isMegaBlockNode(outer)) throw new Error("expected outer block");
        const code = outer.getLastChild();
        if (!$isMegaCodeBlockNode(code)) throw new Error("expected nested code");
        const text = code.getFirstChild();
        if (!$isTextNode(text)) throw new Error("expected code text");
        text.select(1, 1);
      });
      const before = editor.getEditorState().toJSON() as { root: SerializedNodeLike };
      const event = makePasteEvent({
        plain,
        html: '<img src="https://example.com/rich.png" alt="rich" /><b>rich</b>',
        lexical: sameNamespaceLexicalPayload("RICH_LEXICAL"),
      });
      act(() => {
        editor.dispatchCommand(PASTE_COMMAND, event);
      });
      await flushMicrotasks();
      const after = editor.getEditorState().toJSON() as { root: SerializedNodeLike };
      expect(codeText(editor)).toBe(`a${plain}b`);
      const nestedCode = findBlockById(after.root, "nestedcode01");
      expect((nestedCode?.children ?? []).every((child) => child.type === "text" || child.type === "linebreak" || child.type === "tab")).toBe(true);
      const normalizedAfter = structuredClone(after);
      const normalizedBefore = structuredClone(before);
      const afterCode = findBlockById(normalizedAfter.root, "nestedcode01");
      const beforeCode = findBlockById(normalizedBefore.root, "nestedcode01");
      if (afterCode && beforeCode) afterCode.children = beforeCode.children;
      expect(normalizedAfter).toEqual(normalizedBefore);
      cleanup();
    }

    for (const richOnly of [
      { html: "<b>rich html only</b>" },
      { lexical: sameNamespaceLexicalPayload("RICH_ONLY") },
    ]) {
      const { editor } = mountDocumentPlugins({
        initialStateJSON: serializedDoc([
          blockJson("outerblk0001", [
            textJson("outer "),
            codeBlockJson("nestedcode01", [textJson("ab")]),
          ]),
        ]),
      });
      edit(editor, () => {
        const outer = $getRoot().getFirstChild();
        if (!$isMegaBlockNode(outer)) throw new Error("expected outer block");
        const code = outer.getLastChild();
        if (!$isMegaCodeBlockNode(code)) throw new Error("expected nested code");
        const text = code.getFirstChild();
        if (!$isTextNode(text)) throw new Error("expected code text");
        text.select(1, 1);
      });
      const before = editor.getEditorState().toJSON();
      const event = makePasteEvent(richOnly);
      let handled = false;
      act(() => {
        handled = editor.dispatchCommand(PASTE_COMMAND, event);
      });
      await flushMicrotasks();
      expect(handled).toBe(true);
      expect(event.defaultPrevented).toBe(true);
      expect(editor.getEditorState().toJSON()).toEqual(before);
      cleanup();
    }
  });

  it("RN-26-07 follows the DOM caret on immediate paste between ordinary and empty code blocks", async () => {
    {
      const { editor } = mountDocumentPlugins({
        initialStateJSON: serializedDoc([
          blockJson("plainblk0001", [textJson("plain")]),
          codeBlockJson("emptycode001", []),
        ]),
      });
      edit(editor, () => {
        const plain = $getRoot().getFirstChild();
        if (!$isMegaBlockNode(plain)) throw new Error("expected plain block");
        plain.selectEnd();
      });
      const codeEl = editor.getRootElement()!.querySelector('code[data-mega-leaf-block="code"]')!;
      const range = document.createRange();
      range.setStart(codeEl, 0);
      range.collapse(true);
      document.getSelection()!.removeAllRanges();
      document.getSelection()!.addRange(range);
      const event = makePasteEvent({ plain: "((abcdefghijkl))" });
      act(() => {
        editor.dispatchCommand(PASTE_COMMAND, event);
      });
      await flushMicrotasks();
      const root = editor.getEditorState().toJSON().root as SerializedNodeLike;
      expect(codeText(editor)).toBe("((abcdefghijkl))");
      expect(findBlockById(root, "plainblk0001")?.children).toEqual([textJson("plain")]);
      expect(collectNodes(root).some((node) => node.type === "mega-block-ref")).toBe(false);
      cleanup();
    }

    {
      const { editor } = mountDocumentPlugins({
        initialStateJSON: serializedDoc([
          blockJson("plainblk0001", [textJson("plain")]),
          codeBlockJson("codeblock001", [textJson("stay")]),
        ]),
      });
      edit(editor, () => {
        const code = $getRoot().getLastChild();
        if (!$isMegaCodeBlockNode(code)) throw new Error("expected code block");
        code.selectEnd();
      });
      const plainEl = editor.getRootElement()!.querySelector('[data-block-id="plainblk0001"]')!;
      const range = document.createRange();
      range.selectNodeContents(plainEl);
      range.collapse(false);
      document.getSelection()!.removeAllRanges();
      document.getSelection()!.addRange(range);
      const event = makePasteEvent({ plain: "((abcdefghijkl))" });
      act(() => {
        editor.dispatchCommand(PASTE_COMMAND, event);
      });
      await flushMicrotasks();
      const root = editor.getEditorState().toJSON().root as SerializedNodeLike;
      expect(collectNodes(findBlockById(root, "plainblk0001")!).some((node) => node.type === "mega-block-ref")).toBe(true);
      expect(findBlockById(root, "codeblock001")?.children).toEqual([textJson("stay")]);
      cleanup();
    }
  });

  it("RN-26-08 pastes plain text into inline code and blocks rich-only payloads", async () => {
    const plainCases = [
      "((abcdefghijkl))",
      "{{embed: ((abcdefghijkl))}}",
      "![alt](https://example.com/pic.png)",
      "plain words",
    ];
    for (const plain of plainCases) {
      const { editor } = mountDocumentPlugins({
        initialStateJSON: serializedDoc([blockJson("inlineblk001", [textJson("ab", 16)])]),
      });
      edit(editor, () => {
        const block = $getRoot().getFirstChild();
        if (!$isMegaBlockNode(block)) throw new Error("expected block");
        const text = block.getFirstChild();
        if (!$isTextNode(text)) throw new Error("expected inline code text");
        text.select(1, 1);
      });
      const event = makePasteEvent({
        plain,
        html: "<em>different html</em>",
        lexical: sameNamespaceLexicalPayload("DIFFERENT_LEXICAL"),
      });
      act(() => {
        editor.dispatchCommand(PASTE_COMMAND, event);
      });
      await flushMicrotasks();
      const root = editor.getEditorState().toJSON().root as SerializedNodeLike;
      const block = findBlockById(root, "inlineblk001");
      expect(block?.children).toHaveLength(1);
      expect(block?.children?.[0]).toMatchObject({ type: "text", text: `a${plain}b`, format: 16 });
      cleanup();
    }

    for (const richOnly of [
      { html: "<em>rich html only</em>" },
      { lexical: sameNamespaceLexicalPayload("RICH_ONLY") },
    ]) {
      const { editor } = mountDocumentPlugins({
        initialStateJSON: serializedDoc([blockJson("inlineblk001", [textJson("ab", 16)])]),
      });
      edit(editor, () => {
        const block = $getRoot().getFirstChild();
        if (!$isMegaBlockNode(block)) throw new Error("expected block");
        const text = block.getFirstChild();
        if (!$isTextNode(text)) throw new Error("expected inline code text");
        text.select(1, 1);
      });
      const before = editor.getEditorState().toJSON();
      const event = makePasteEvent(richOnly);
      let handled = false;
      act(() => {
        handled = editor.dispatchCommand(PASTE_COMMAND, event);
      });
      await flushMicrotasks();
      expect(handled).toBe(true);
      expect(event.defaultPrevented).toBe(true);
      expect(editor.getEditorState().toJSON()).toEqual(before);
      cleanup();
    }
  });

  it("RN-26-16 keeps saved inline-code [[title]] literal across reload and autosave", async () => {
    vi.useFakeTimers();
    const initialCodeText = textJson("[[标题]]", 16);
    const initial = serializedDoc([
      blockJson("inlineblk001", [initialCodeText]),
      blockJson("markerblk001", [textJson("note")]),
    ]);
    const saves: string[] = [];
    const { editor, unmount } = mountDocumentPlugins({
      initialStateJSON: initial,
      onAutoSave: (body) => saves.push(body),
    });

    edit(editor, () => {
      const target = $getRoot().getLastChild();
      if (!$isMegaBlockNode(target)) throw new Error("expected marker block");
      const text = target.getFirstChild();
      if (!$isTextNode(text)) throw new Error("expected marker text");
      text.select(text.getTextContentSize(), text.getTextContentSize());
    });
    typeChar(editor, " MARK_RN2616");

    act(() => {
      vi.advanceTimersByTime(2_100);
    });
    const savesBeforeUnmount = [...saves];
    const editorSnapshot = editor.getEditorState().toJSON() as { root: SerializedNodeLike };
    unmount();

    expect(savesBeforeUnmount.length).toBeGreaterThan(0);
    const parsedSaves = [...saves, JSON.stringify(editorSnapshot)].map((raw) => JSON.parse(raw) as { root: SerializedNodeLike });
    for (const snapshot of parsedSaves) {
      const all = collectNodes(snapshot.root);
      expect(all.some((node) => node.type === "mega-ref")).toBe(false);
      const inlineBlock = findBlockById(snapshot.root, "inlineblk001");
      expect(inlineBlock?.children).toHaveLength(1);
      const node = inlineBlock?.children?.[0];
      expect({ type: node?.type, text: node?.text, format: node?.format }).toEqual({
        type: initialCodeText.type,
        text: initialCodeText.text,
        format: initialCodeText.format,
      });
    }
    expect(
      savesBeforeUnmount.some((raw) => {
        const parsed = JSON.parse(raw) as { root: SerializedNodeLike };
        const markerBlock = findBlockById(parsed.root, "markerblk001");
        return (markerBlock?.children ?? []).some((child) => child.text?.includes("MARK_RN2616"));
      }),
    ).toBe(true);
  });

  it("ignores paste events targeting embedded input elements while selection is in a code block", async () => {
    const { editor } = mountDocumentPlugins({
      initialStateJSON: serializedDoc([codeBlockJson("codeblock001", [textJson("keep", 0)])]),
    });
    edit(editor, () => {
      const code = $getRoot().getFirstChild();
      if (!$isMegaCodeBlockNode(code)) throw new Error("expected code block");
      const text = code.getFirstChild();
      if (!$isTextNode(text)) throw new Error("expected code text");
      text.select(4, 4);
    });
    const before = editor.getEditorState().toJSON();
    const host = document.createElement("span");
    host.setAttribute("contenteditable", "false");
    const input = document.createElement("input");
    host.appendChild(input);
    editor.getRootElement()?.appendChild(host);
    input.focus();
    const event = makePasteEvent({ plain: "injected" });
    Object.defineProperty(event, "target", { value: input });
    let handled = false;
    await act(async () => {
      handled = editor.dispatchCommand(PASTE_COMMAND, event);
      await Promise.resolve();
    });
    expect(handled).toBe(false);
    expect(event.defaultPrevented).toBe(false);
    expect(editor.getEditorState().toJSON()).toEqual(before);
    host.remove();
  });
});
