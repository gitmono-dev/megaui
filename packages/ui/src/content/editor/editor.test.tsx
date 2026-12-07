/**
 * UI-06 AC1/AC2/AC4 coverage for `MegaContentEditor` (megaui-only test file, no upstream
 * source — upstream's `editor.tsx` had no colocated test).
 *
 * AC1: editor init/input/serialize round-trip (editor state JSON ↔ mega blocks).
 * AC2: collab configured (`collab.url` set) but missing `token` → explicit read-only,
 *      no silent autosave of unsynced edits.
 * AC4: `collab` unset → plain local/editable mode, autosave still fires (no silent data
 *      loss vs. a "half-wired collab" editor that neither syncs nor persists).
 */
// @vitest-environment happy-dom
import * as React from "react";
import { useEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const recordedBlockIds = vi.hoisted(() => ({ queue: [] as string[] }));
vi.mock("@megaui/core", async () => {
  const actual = await vi.importActual<typeof import("@megaui/core")>("@megaui/core");
  return {
    ...actual,
    generateBlockId: () => recordedBlockIds.queue.shift() ?? actual.generateBlockId(),
  };
});
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createHeadlessEditor } from "@lexical/headless";
import { $createAutoLinkNode, $createLinkNode, $isAutoLinkNode } from "@lexical/link";
import { $createTextNode, $getRoot, $getSelection, $isRangeSelection, $isTextNode, KEY_ARROW_DOWN_COMMAND, KEY_BACKSPACE_COMMAND, KEY_ENTER_COMMAND, KEY_SPACE_COMMAND, KEY_TAB_COMMAND, UNDO_COMMAND, type LexicalEditor } from "lexical";
import { $createEditorBlockRefNode, $createEditorRefNode } from "./nodes";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { $createMegaBlock, $createMegaCodeBlock, $createRoamMacro, $isMegaBlockNode, $isMegaCodeBlockNode, generateBlockId, MEGA_CONTENT_BLOCK_NODES, type MegaBlockNode } from "@megaui/content";
import { $getMegaBlockInlineText } from "./commands";
import { MegaContentEditor } from "./editor";
import { QuickCommandsPlugin } from "./plugins/quick-commands";
import { getContentPresetConfig } from "./preset";

type SerializedNode = { type: string; children: SerializedNode[]; [key: string]: unknown };
type EditorJson = { root: { children: SerializedNode[] } };

function editorJson(editor: LexicalEditor): EditorJson {
  return editor.getEditorState().toJSON() as unknown as EditorJson;
}

function serializedAt(json: EditorJson, blockIndex: number, childIndex?: number): SerializedNode {
  const block = json.root.children[blockIndex];
  if (!block) throw new Error(`missing serialized block ${blockIndex}`);
  if (childIndex === undefined) return block;
  const child = block.children[childIndex];
  if (!child) throw new Error(`missing serialized child ${childIndex}`);
  return child;
}

afterEach(cleanup);

/** Builds a one-block `document` preset initial state JSON via a headless editor (not hand-rolled JSON). */
function makeInitialStateJSON(text: string, blockId = generateBlockId()): { json: string; blockId: string } {
  const editor = createHeadlessEditor({
    namespace: "editor-test-seed",
    nodes: [...MEGA_CONTENT_BLOCK_NODES],
    onError: (error) => {
      throw error;
    },
  });
  editor.update(
    () => {
      const block = $createMegaBlock("text", blockId);
      block.append($createTextNode(text));
      $getRoot().append(block);
    },
    { discrete: true },
  );
  return { json: JSON.stringify(editor.getEditorState().toJSON()), blockId };
}

function readBlockText(json: string): string {
  const editor = createHeadlessEditor({
    namespace: "editor-test-read",
    nodes: [...MEGA_CONTENT_BLOCK_NODES],
    onError: (error) => {
      throw error;
    },
  });
  const state = editor.parseEditorState(json);
  let text = "";
  state.read(() => {
    const [block] = $getRoot().getChildren();
    text = $isMegaBlockNode(block) ? $getMegaBlockInlineText(block as MegaBlockNode) : "";
  });
  return text;
}

/** Grabs the live Lexical editor instance from inside `MegaContentEditor`'s composer via `children`. */
function EditorCapture({ onReady }: { onReady: (editor: LexicalEditor) => void }) {
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    onReady(editor);
  }, [editor, onReady]);
  return null;
}

describe("MegaContentEditor init / AC4 local mode", () => {
  it("mounts in local/editable mode when collab is unset, rendering the seeded block text", () => {
    const { json } = makeInitialStateJSON("Hello world");
    render(<MegaContentEditor initialStateJSON={json} placeholder="Write…" preset="document" />);

    const container = document.querySelector('[data-mega-content="editor"]');
    expect(container).not.toBeNull();
    expect(container?.getAttribute("data-mega-content-collab-mode")).toBe("local");
    expect(container?.getAttribute("data-mega-content-preset")).toBe("document");

    const contentEditable = document.querySelector('[data-mega-content="content-editable"]');
    expect(contentEditable?.getAttribute("aria-readonly")).toBe("false");
    expect(contentEditable?.getAttribute("contenteditable")).toBe("true");
    expect(contentEditable?.textContent).toContain("Hello world");
  });

  it("registers a node type set matching the document preset config", () => {
    const documentTypes = getContentPresetConfig("document").nodes.map((klass) => klass.getType()).sort();
    expect(documentTypes).toContain("mega-block");
    expect(documentTypes).toContain("mega-ref");
    expect(documentTypes).toContain("mega-embed");
    expect(documentTypes).toContain("mega-block-ref");
  });
});

describe("MegaContentEditor input/serialize round-trip (AC1)", () => {
  it("edits made via the live editor serialize back out to the same mega-block text", async () => {
    const { json, blockId } = makeInitialStateJSON("Hello");
    let liveEditor!: LexicalEditor;
    let readStateJSON: (() => string) | undefined;

    render(
      <MegaContentEditor
        initialStateJSON={json}
        placeholder="Write…"
        preset="document"
        registerStateReader={(reader) => {
          readStateJSON = reader;
        }}
      >
        <EditorCapture onReady={(e) => (liveEditor = e)} />
      </MegaContentEditor>,
    );

    // Sanity: the reader reflects the seeded state before any edit.
    expect(readBlockText(readStateJSON!())).toBe("Hello");

    // Simulate a user edit: append " world" to the seeded block's text.
    await act(async () => {
      liveEditor.update(
        () => {
          const found = $getRoot()
            .getChildren()
            .find((node) => $isMegaBlockNode(node) && (node as MegaBlockNode).getBlockId() === blockId);
          const block = found as MegaBlockNode;
          const [textNode] = block.getChildren();
          (textNode as unknown as { setTextContent: (t: string) => void }).setTextContent("Hello world");
        },
        { discrete: true },
      );
    });

    const serialized = readStateJSON!();
    expect(readBlockText(serialized)).toBe("Hello world");

    // Full round-trip: the exported JSON re-parses into an editor with the same block id/text.
    const rehydrated = createHeadlessEditor({
      namespace: "editor-test-rehydrate",
      nodes: [...MEGA_CONTENT_BLOCK_NODES],
      onError: (error) => {
        throw error;
      },
    });
    const state = rehydrated.parseEditorState(serialized);
    state.read(() => {
      const [block] = $getRoot().getChildren();
      expect($isMegaBlockNode(block)).toBe(true);
      expect((block as MegaBlockNode).getBlockId()).toBe(blockId);
      expect($getMegaBlockInlineText(block as MegaBlockNode)).toBe("Hello world");
    });
  });
});

describe("MegaContentEditor AC4: unset collab URL keeps local editing + autosave (no silent data loss)", () => {
  it("debounced autosave fires with the edited content when collab is not configured", async () => {
    vi.useFakeTimers();
    try {
      const { json, blockId } = makeInitialStateJSON("Draft");
      let liveEditor!: LexicalEditor;
      const onAutoSave = vi.fn();

      render(
        <MegaContentEditor initialStateJSON={json} onAutoSave={onAutoSave} placeholder="Write…" preset="document">
          <EditorCapture onReady={(e) => (liveEditor = e)} />
        </MegaContentEditor>,
      );

      act(() => {
        liveEditor.update(
          () => {
            const found = $getRoot()
              .getChildren()
              .find((node) => $isMegaBlockNode(node) && (node as MegaBlockNode).getBlockId() === blockId);
            const block = found as MegaBlockNode;
            const [textNode] = block.getChildren();
            (textNode as unknown as { setTextContent: (t: string) => void }).setTextContent("Draft edited");
          },
          { discrete: true },
        );
      });

      expect(onAutoSave).not.toHaveBeenCalled();

      act(() => {
        vi.advanceTimersByTime(2_100);
      });

      expect(onAutoSave).toHaveBeenCalledTimes(1);
      const saved = onAutoSave.mock.calls[0]![0] as string;
      expect(readBlockText(saved)).toBe("Draft edited");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("MegaContentEditor AC2: collab configured but missing token → fail-closed read-only", () => {
  it("renders read-only, non-editable, and never invokes onAutoSave for unsynced local edits", () => {
    const { json } = makeInitialStateJSON("Server copy");
    const onAutoSave = vi.fn();

    render(
      <MegaContentEditor
        collab={{ documentName: "container:doc:1", url: "wss://collab.example.test", token: undefined }}
        initialStateJSON={json}
        onAutoSave={onAutoSave}
        placeholder="Write…"
        preset="document"
      />,
    );

    const container = document.querySelector('[data-mega-content="editor"]');
    expect(container?.getAttribute("data-mega-content-collab-mode")).toBe("readonly");

    const contentEditable = document.querySelector('[data-mega-content="content-editable"]');
    expect(contentEditable?.getAttribute("aria-readonly")).toBe("true");
    expect(contentEditable?.getAttribute("contenteditable")).toBe("false");

    expect(onAutoSave).not.toHaveBeenCalled();
  });

  it("stays local/editable when collab.url itself is unset, even if a stray token is present (AC4 precedence)", () => {
    const { json } = makeInitialStateJSON("Untracked");
    render(
      <MegaContentEditor
        collab={{ documentName: "", url: "", token: "irrelevant" }}
        initialStateJSON={json}
        placeholder="Write…"
        preset="document"
      />,
    );
    const container = document.querySelector('[data-mega-content="editor"]');
    expect(container?.getAttribute("data-mega-content-collab-mode")).toBe("local");
    const contentEditable = document.querySelector('[data-mega-content="content-editable"]');
    expect(contentEditable?.getAttribute("aria-readonly")).toBe("false");
  });
});

function seedDocument(build: () => void): string {
  const editor = createHeadlessEditor({
    namespace: "rn25-seed",
    nodes: [...getContentPresetConfig("document").nodes],
    onError: (error) => { throw error; },
  });
  editor.update(build, { discrete: true });
  return JSON.stringify(editor.getEditorState().toJSON());
}

function mountEditor(preset: "document" | "comment" | "chat", json: string, onSend?: (body: string) => void) {
  let editor!: LexicalEditor;
  render(
    <MegaContentEditor initialStateJSON={json} onSend={onSend} placeholder="" preset={preset}>
      <EditorCapture onReady={(ready) => { editor = ready; }} />
    </MegaContentEditor>,
  );
  return editor;
}

function choose(editor: LexicalEditor, select: () => void) {
  act(() => { editor.update(select, { discrete: true }); });
}

async function pressEnter(editor: LexicalEditor, init?: KeyboardEventInit) {
  const event = new KeyboardEvent("keydown", { key: "Enter", cancelable: true, ...init });
  await act(async () => {
    editor.dispatchCommand(KEY_ENTER_COMMAND, event);
    await Promise.resolve();
  });
  return event;
}

function blocksOf(): MegaBlockNode[] {
  return $getRoot().getChildren().filter($isMegaBlockNode) as MegaBlockNode[];
}

function twoBlocks(): [MegaBlockNode, MegaBlockNode] {
  const blocks = blocksOf();
  const original = blocks[0];
  const created = blocks[1];
  if (!original || !created) throw new Error("expected two blocks");
  return [original, created];
}

describe("RN-25 document editor split", () => {
  it("RN-25-09 keeps one table after Enter at the start of a table source", async () => {
    const json = seedDocument(() => {
      const source = $createMegaBlock("text", "tablesource1", false, false, null, true);
      const row = $createMegaBlock("text", "tablerow0001");
      row.append($createTextNode("Alpha"));
      source.append(row);
      $getRoot().append(source);
      source.select(0, 0);
    });
    const editor = mountEditor("document", json);
    choose(editor, () => {
      const source = $getRoot().getFirstChild();
      if ($isMegaBlockNode(source)) source.select(0, 0);
    });
    await pressEnter(editor);
    editor.getEditorState().read(() => {
      expect(blocksOf()).toHaveLength(2);
    });
    const tables = document.querySelectorAll("table");
    expect(tables).toHaveLength(1);
    const table = tables.item(0);
    expect(table?.closest("[data-block-id]")).not.toBeNull();
    expect(document.body.textContent).toContain("Alpha");
  });

  it.each([
    ["middle", 20],
    ["end", "https://example.com/guide".length],
    ["start", 0],
  ] as const)("RN-25-10 keeps the autolink address when splitting at the %s", async (_name, offset) => {
    const url = "https://example.com/guide";
    const json = seedDocument(() => {
      const block = $createMegaBlock("text", "autolink0001");
      const link = $createAutoLinkNode(url);
      const text = $createTextNode(url);
      link.append(text);
      block.append(link);
      $getRoot().append(block);
      text.select(offset, offset);
    });
    const editor = mountEditor("document", json);
    choose(editor, () => {
      const text = $getRoot().getFirstDescendant();
      if ($isTextNode(text)) text.select(offset, offset);
    });
    const beforeLink = serializedAt(editorJson(editor), 0, 0);
    await pressEnter(editor);
    await act(async () => { await Promise.resolve(); });
    const after = editorJson(editor);
    editor.getEditorState().read(() => {
      const [original, created] = twoBlocks();
      if (offset === 0) {
        expect(created.getTextContent()).toBe(url);
        expect($isAutoLinkNode(created.getFirstChild())).toBe(true);
        expect(serializedAt(after, 1, 0)).toEqual(beforeLink);
      } else if (offset === url.length) {
        expect(original.getTextContent()).toBe(url);
        expect($isAutoLinkNode(original.getFirstChild())).toBe(true);
        expect(serializedAt(after, 0, 0)).toEqual(beforeLink);
      } else {
        expect(original.getTextContent()).toBe(url.slice(0, offset));
        expect(created.getTextContent()).toBe(url.slice(offset));
        expect(original.getFirstChild()?.exportJSON()).toMatchObject({ url });
        expect(created.getFirstChild()?.exportJSON()).toMatchObject({ url });
      }
    });
  });

  it("RN-25-11 keeps the following autolink intact after a split", async () => {
    const next = "https://example.org/next";
    const json = seedDocument(() => {
      const block = $createMegaBlock("text", "autolink0002");
      const first = $createAutoLinkNode("https://example.com/guide");
      const text = $createTextNode("https://example.com/guide");
      first.append(text);
      const second = $createAutoLinkNode(next);
      second.append($createTextNode(next));
      block.append(first, $createTextNode(" "), second, $createTextNode(" 尾"));
      $getRoot().append(block);
      text.select(20, 20);
    });
    const editor = mountEditor("document", json);
    choose(editor, () => {
      const text = $getRoot().getFirstDescendant();
      if ($isTextNode(text)) text.select(20, 20);
    });
    const saved = serializedAt(editorJson(editor), 0, 2);
    await pressEnter(editor);
    const link = serializedAt(editorJson(editor), 1).children.find((node) => node.type === "autolink");
    expect(link).toEqual(saved);
    editor.getEditorState().read(() => {
      expect(twoBlocks()[1].getTextContent()).toContain("尾");
    });
  });

  it("RN-25-12 RN-25-13 splits a styled link and keeps the block reference after it", async () => {
    const json = seedDocument(() => {
      const block = $createMegaBlock("text", "styledlink01");
      const link = $createLinkNode("https://example.com/guide", { target: "_blank", rel: "noopener", title: "Guide" });
      const plain = $createTextNode("指南");
      const strong = $createTextNode("手册");
      strong.toggleFormat("bold");
      link.append(plain, strong);
      const ref = $createEditorBlockRefNode({ targetDocId: "doc-1", targetBlockId: "block-1", label: "来源" });
      block.append(link, ref);
      $getRoot().append(block);
      plain.select(1, 1);
    });
    const editor = mountEditor("document", json);
    choose(editor, () => {
      const text = $getRoot().getFirstDescendant();
      if ($isTextNode(text)) text.select(1, 1);
    });
    await pressEnter(editor);
    editor.getEditorState().read(() => {
      const [original, created] = twoBlocks();
      const left = original.getFirstChild();
      const right = created.getFirstChild();
      expect(left?.exportJSON()).toMatchObject({ url: "https://example.com/guide", target: "_blank", rel: "noopener", title: "Guide" });
      expect(right?.exportJSON()).toMatchObject({ url: "https://example.com/guide", target: "_blank", rel: "noopener", title: "Guide" });
      expect(original.getTextContent()).toBe("指");
      expect(created.getTextContent()).toContain("南手册");
      expect(created.getChildren().at(-1)?.getType()).toBe("mega-block-ref");
    });
  });

  it("RN-25-14 RN-25-15 turns a moved table macro into a table source and moves the caret into it", async () => {
    const json = seedDocument(() => {
      const block = $createMegaBlock("text", "beforetable1");
      const text = $createTextNode("前{{[[table]]}}");
      block.append(text);
      $getRoot().append(block);
      text.select(1, 1);
    });
    const editor = mountEditor("document", json);
    choose(editor, () => {
      const text = $getRoot().getFirstDescendant();
      if ($isTextNode(text)) text.select(1, 1);
    });
    await pressEnter(editor);
    await act(async () => { await Promise.resolve(); });
    editor.getEditorState().read(() => {
      const [original, created] = twoBlocks();
      expect(original.getTextContent()).toBe("前");
      expect(created.getTableSource()).toBe(true);
      const selection = $getSelection();
      const anchor = $isRangeSelection(selection) ? selection.anchor.getNode() : null;
      expect(anchor?.getParents().some((node) => node.is(created)) || anchor?.is(created)).toBe(true);
      expect(anchor?.getParents().some((node) => node.is(original))).toBe(false);
    });
  });

  it("RN-25-16 converts a moved TODO macro on the new block", async () => {
    const json = seedDocument(() => {
      const block = $createMegaBlock("text", "beforetodo01");
      const text = $createTextNode("前{{[[TODO]]}} 任务");
      block.append(text);
      $getRoot().append(block);
      text.select(1, 1);
    });
    const editor = mountEditor("document", json);
    choose(editor, () => {
      const text = $getRoot().getFirstDescendant();
      if ($isTextNode(text)) text.select(1, 1);
    });
    await pressEnter(editor);
    await act(async () => { await Promise.resolve(); });
    editor.getEditorState().read(() => {
      const [original, created] = twoBlocks();
      expect(original.getTextContent()).toBe("前");
      expect(created.getVariant()).toBe("todo");
      expect(created.getTextContent()).toBe("任务");
    });
  });

  it("RN-25-17 RN-25-18 keeps formatted text with its reference and undo restores it", async () => {
    const json = seedDocument(() => {
      const block = $createMegaBlock("text", "formatref001");
      const text = $createTextNode("helloworld");
      text.toggleFormat("bold");
      block.append(text, $createEditorRefNode({ kind: "doc", targetTitle: "Planning", targetId: "doc-1" }));
      $getRoot().append(block);
      text.select(5, 5);
    });
    const editor = mountEditor("document", json);
    choose(editor, () => {
      const text = $getRoot().getFirstDescendant();
      if ($isTextNode(text)) text.select(5, 5);
    });
    const before = JSON.stringify(editor.getEditorState().toJSON());
    await pressEnter(editor);
    editor.getEditorState().read(() => {
      const created = twoBlocks()[1];
      const tail = created.getChildren()[0];
      const ref = created.getChildren()[1];
      expect($isTextNode(tail) && tail.hasFormat("bold") && tail.getTextContent()).toBe("world");
      expect(ref?.getType()).toBe("mega-ref");
    });
    await act(async () => { editor.dispatchCommand(UNDO_COMMAND, undefined); });
    expect(JSON.stringify(editor.getEditorState().toJSON())).toBe(before);
  });

  it.each(["comment", "chat"] as const)("RN-25-19 RN-25-20 %s preset keeps the previous text-only split", async (preset) => {
    const nodes = getContentPresetConfig(preset).nodes;
    const seeder = createHeadlessEditor({ namespace: "legacy-seed", nodes: [...nodes], onError: (error) => { throw error; } });
    seeder.update(() => {
      const block = $createMegaBlock("text", "legacyblock1");
      const text = $createTextNode("helloworld");
      text.toggleFormat("bold");
      block.append(text, $createEditorRefNode({ kind: "doc", targetTitle: "Planning", targetId: "doc-1" }));
      $getRoot().append(block);
      text.select(5, 5);
    }, { discrete: true });
    const editor = mountEditor(preset, JSON.stringify(seeder.getEditorState().toJSON()));
    choose(editor, () => {
      const text = $getRoot().getFirstDescendant();
      if ($isTextNode(text)) text.select(5, 5);
    });
    await pressEnter(editor);
    editor.getEditorState().read(() => {
      const [original, created] = twoBlocks();
      const createdText = created.getFirstChild();
      expect(original.getChildren().some((node) => node.getType() === "mega-ref")).toBe(true);
      expect(created.getTextContent()).toBe("world");
      expect($isTextNode(createdText) && createdText.hasFormat("bold")).toBe(false);
    });
  });

  it("RN-25-21 chat Mod+Enter sends once", async () => {
    const json = seedDocument(() => {
      const block = $createMegaBlock("text", "chatblock001");
      block.append($createTextNode("hello"));
      $getRoot().append(block);
    });
    const onSend = vi.fn();
    const editor = mountEditor("chat", json, onSend);
    await pressEnter(editor, { metaKey: true });
    expect(onSend).toHaveBeenCalledTimes(1);
  });
});

describe("RN-02 presets without document inline marks", () => {
  function typeClosingUnderscore(preset: "comment" | "chat") {
    const json = seedDocument(() => {
      const block = $createMegaBlock("text", "literalblock1");
      const text = $createTextNode("__文字_");
      block.append(text);
      $getRoot().append(block);
    });
    const editor = mountEditor(preset, json);
    act(() => editor.update(() => {
      const text = $getRoot().getFirstDescendant();
      if ($isTextNode(text)) text.select(text.getTextContentSize(), text.getTextContentSize());
    }, { discrete: true }));
    act(() => editor.update(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) throw new Error("expected a caret");
      selection.insertText("_");
    }, { discrete: true }));
    act(() => editor.update(() => {}, { discrete: true }));
    editor.getEditorState().read(() => {
      const text = $getRoot().getFirstDescendant();
      expect($isTextNode(text) && text.getTextContent()).toBe("__文字__");
      expect($isTextNode(text) && text.getFormat()).toBe(0);
    });
  }

  it("RN-02-14 comment preset keeps typed markers literal", () => {
    typeClosingUnderscore("comment");
  });

  it("RN-02-15 chat preset keeps typed markers literal", () => {
    typeClosingUnderscore("chat");
  });
});

describe("RN-35 code keys stay off comment and chat", () => {
  function caret(editor: LexicalEditor) {
    return editor.getEditorState().read(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) return null;
      const point = (kind: "anchor" | "focus") => {
        const endpoint = selection[kind];
        const path: number[] = [];
        let current: ReturnType<typeof endpoint.getNode> | null = endpoint.getNode();
        while (current?.getParent()) {
          path.unshift(current.getIndexWithinParent());
          current = current.getParent();
        }
        return { path, offset: endpoint.offset, type: endpoint.type };
      };
      return { anchor: point("anchor"), focus: point("focus") };
    });
  }

  async function pressKey(editor: LexicalEditor, key: "Enter" | "Tab" | "Backspace") {
    const event = new KeyboardEvent("keydown", { cancelable: true, bubbles: true, key });
    await act(async () => {
      if (key === "Enter") editor.dispatchCommand(KEY_ENTER_COMMAND, event);
      else if (key === "Tab") editor.dispatchCommand(KEY_TAB_COMMAND, event);
      else editor.dispatchCommand(KEY_BACKSPACE_COMMAND, event);
      await Promise.resolve();
    });
  }

  it("RN-35-11 chat Mod+Enter sends once and does not create a block", async () => {
    const json = seedDocument(() => {
      const code = $createMegaCodeBlock("codeblock001");
      code.append($createTextNode("abcd"));
      $getRoot().append(code);
    });
    const onSend = vi.fn();
    const editor = mountEditor("chat", json, onSend);
    const before = editor.getEditorState().toJSON();
    await pressEnter(editor, { metaKey: true });
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(editor.getEditorState().toJSON()).toEqual(before);
  });

  it("RN-35-12 comment and chat keep the pre-change code key behavior", async () => {
    const text = (value: string) => ({ detail: 0, format: 0, mode: "normal", style: "", text: value, type: "text", version: 1 });
    const block = (blockId: string, children: object[]) => ({
      blockId, children, collapsed: false, direction: null, format: "", indent: 0, type: "mega-block", variant: "text", version: 1,
    });
    const code = (blockId: string, value: string) => ({
      blockId, children: value ? [text(value)] : [], direction: null, format: "", indent: 0, language: "", type: "mega-code-block", version: 1,
    });
    const root = (children: object[]) => ({ root: { children, direction: null, format: "", indent: 0, type: "root", version: 1 } });
    const enterBody = root([
      block("beforeblock1", [text("before")]),
      block("parentblock1", [text("parent"), code("codeblock001", "ab")]),
      block("newblock0001", [text("cd")]),
    ]);
    const commentTabBody = root([
      block("beforeblock1", [text("before"), block("parentblock1", [text("parent"), code("codeblock001", "abcd")])]),
    ]);
    const chatTabBody = root([
      block("beforeblock1", [text("before")]),
      block("parentblock1", [text("parent"), code("codeblock001", "abcd")]),
    ]);
    const backspaceBody = root([block("todoparent01", [code("emptycode001", "")])]);
    const expected = {
      comment: {
        enter: { body: enterBody, caret: { anchor: { path: [2, 0], offset: 0, type: "text" }, focus: { path: [2, 0], offset: 0, type: "text" } } },
        tab: { body: commentTabBody, caret: { anchor: { path: [0, 1, 1, 0], offset: 2, type: "text" }, focus: { path: [0, 1, 1, 0], offset: 2, type: "text" } } },
        backspace: { body: backspaceBody, caret: { anchor: { path: [0, 0], offset: 0, type: "element" }, focus: { path: [0, 0], offset: 0, type: "element" } } },
      },
      chat: {
        enter: { body: enterBody, caret: { anchor: { path: [2, 0], offset: 0, type: "text" }, focus: { path: [2, 0], offset: 0, type: "text" } } },
        tab: { body: chatTabBody, caret: { anchor: { path: [1, 1, 0], offset: 2, type: "text" }, focus: { path: [1, 1, 0], offset: 2, type: "text" } } },
        backspace: { body: backspaceBody, caret: { anchor: { path: [0, 0], offset: 0, type: "element" }, focus: { path: [0, 0], offset: 0, type: "element" } } },
      },
    } as const;
    for (const preset of ["comment", "chat"] as const) {
      for (const key of ["enter", "tab", "backspace"] as const) {
        recordedBlockIds.queue = key === "enter" ? ["newblock0001"] : [];
        const json = seedDocument(() => {
          if (key === "backspace") {
            const parent = $createMegaBlock("text", "todoparent01");
            parent.append($createRoamMacro("{{[[TODO]]}}"));
            parent.append($createMegaCodeBlock("emptycode001"));
            $getRoot().append(parent);
            return;
          }
          const before = $createMegaBlock("text", "beforeblock1");
          before.append($createTextNode("before"));
          const parent = $createMegaBlock("text", "parentblock1");
          const nested = $createMegaCodeBlock("codeblock001");
          nested.append($createTextNode("abcd"));
          parent.append($createTextNode("parent"), nested);
          $getRoot().append(before, parent);
        });
        const editor = mountEditor(preset, json);
        act(() => editor.update(() => {
          if (key === "backspace") {
            const parent = $getRoot().getFirstChild();
            const empty = $isMegaBlockNode(parent) ? parent.getLastChild() : null;
            if ($isMegaCodeBlockNode(empty)) empty.select(0, 0);
            return;
          }
          const nested = $getRoot().getLastDescendant();
          if ($isTextNode(nested)) nested.select(2, 2);
        }, { discrete: true }));
        if (key === "enter") await pressKey(editor, "Enter");
        if (key === "tab") await pressKey(editor, "Tab");
        if (key === "backspace") await pressKey(editor, "Backspace");
        expect(editor.getEditorState().toJSON()).toEqual(expected[preset][key].body);
        expect(caret(editor)).toEqual(expected[preset][key].caret);
        cleanup();
      }
    }
  });
});

describe("RN-36 code block typeahead suppression", () => {
  const WIKILINK_LABELS = { ariaLabel: "Wikilinks", createPage: 'Create "{title}"', empty: "No matches" };
  const BLOCK_REF_LABELS = { ariaLabel: "Block refs", empty: "No matches" };
  const EMBED_LABELS = { ariaLabel: "Embeds", empty: "No matches", pagesGroup: "Pages", blocksGroup: "Blocks" };
  const QUICK_COMMAND_LABELS = {
    ariaLabel: "Quick commands",
    blockReference: "Block reference",
    pageReference: "Page reference",
    tagPage: "Tag page",
    todo: "TODO",
    table: "Table",
    image: "Image",
  };

  function makeDeferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((res) => {
      resolve = res;
    });
    return { promise, resolve };
  }

  function findSerializedBlock(json: EditorJson, blockId: string): SerializedNode {
    const visit = (nodes: readonly SerializedNode[]): SerializedNode | null => {
      for (const node of nodes) {
        if (node.blockId === blockId) return node;
        if (Array.isArray(node.children)) {
          const found = visit(node.children);
          if (found) return found;
        }
      }
      return null;
    };
    const match = visit(json.root.children);
    if (!match) throw new Error(`missing serialized block ${blockId}`);
    return match;
  }

  function serializedText(node: SerializedNode): string {
    if (node.type === "text" && typeof node.text === "string") return node.text;
    if (node.type === "linebreak") return "\n";
    return Array.isArray(node.children) ? node.children.map(serializedText).join("") : "";
  }

  function allSerializedNodes(json: EditorJson): SerializedNode[] {
    const out: SerializedNode[] = [];
    const visit = (nodes: readonly SerializedNode[]) => {
      for (const node of nodes) {
        out.push(node);
        if (Array.isArray(node.children)) visit(node.children);
      }
    };
    visit(json.root.children);
    return out;
  }

  async function typeCharByChar(editor: LexicalEditor, value: string): Promise<void> {
    for (const ch of value) {
      await act(async () => {
        editor.update(() => {
          const selection = $getSelection();
          if (!$isRangeSelection(selection)) throw new Error("expected range selection");
          selection.insertText(ch);
        }, { discrete: true });
        await Promise.resolve();
      });
    }
  }

  async function pressArrowDown(editor: LexicalEditor): Promise<{ handled: boolean; defaultPrevented: boolean }> {
    const event = new KeyboardEvent("keydown", { key: "ArrowDown", cancelable: true, bubbles: true });
    let handled = false;
    await act(async () => {
      handled = editor.dispatchCommand(KEY_ARROW_DOWN_COMMAND, event);
      await Promise.resolve();
    });
    return { handled, defaultPrevented: event.defaultPrevented };
  }

  it("RN-36-01 suppresses all eight triggers and their async searches inside document code blocks", async () => {
    const wikilinkSearch = vi.fn().mockResolvedValue([
      { kind: "doc", targetTitle: "Planning", targetId: "doc-1" },
      { kind: "issue", targetTitle: "Issue 42", targetId: "42" },
      { kind: "cl", targetTitle: "CL 42", targetId: "42" },
      { kind: "user", targetTitle: "alice", targetId: "user-1" },
    ]);
    const blockRefSearch = vi.fn().mockResolvedValue([
      { targetDocId: "doc-1", targetBlockId: "targetblk001", label: "Target block", detail: "Doc › Target block" },
    ]);
    const embedSearch = vi.fn().mockResolvedValue([
      { kind: "page", targetDocId: "doc-1", label: "Roadmap", detail: "Roadmap" },
    ]);
    const json = seedDocument(() => {
      const plain = $createMegaBlock("text", "plainblk0001");
      plain.append($createTextNode("seed "));
      const code = $createMegaCodeBlock("codeblk00001");
      code.append($createTextNode("seed "));
      $getRoot().append(plain, code);
    });
    let editor!: LexicalEditor;
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MegaContentEditor
          blockRefs={{ labels: BLOCK_REF_LABELS, search: blockRefSearch }}
          embeds={{ labels: EMBED_LABELS, search: embedSearch }}
          initialStateJSON={json}
          placeholder=""
          preset="document"
          wikilinks={{ labels: WIKILINK_LABELS, search: wikilinkSearch }}
        >
          <QuickCommandsPlugin labels={QUICK_COMMAND_LABELS} />
          <EditorCapture onReady={(ready) => { editor = ready; }} />
        </MegaContentEditor>
      </QueryClientProvider>,
    );

    const triggers = [
      { input: "[[", menu: "wikilink-menu", spy: wikilinkSearch, expectedQuery: "" },
      { input: "#Plan", menu: "wikilink-menu", spy: wikilinkSearch, expectedQuery: "Plan" },
      { input: "#42", menu: "wikilink-menu", spy: wikilinkSearch, expectedQuery: "42" },
      { input: "!42", menu: "wikilink-menu", spy: wikilinkSearch, expectedQuery: "42" },
      { input: "@alice", menu: "wikilink-menu", spy: wikilinkSearch, expectedQuery: "alice" },
      { input: "((Target", menu: "block-ref-menu", spy: blockRefSearch, expectedQuery: "Target" },
      { input: "{{Road", menu: "embed-menu", spy: embedSearch, expectedQuery: "Road" },
      { input: "/", menu: "quick-command-menu", spy: null, expectedQuery: null },
    ] as const;

    const resetBlocks = async (focusTarget: "plain" | "code") => {
      await act(async () => {
        editor.update(() => {
          const [plain, code] = $getRoot().getChildren();
          if (!$isMegaBlockNode(plain) || !$isMegaCodeBlockNode(code)) throw new Error("expected plain and code blocks");
          plain.clear();
          const plainText = $createTextNode("seed ");
          plain.append(plainText);
          code.clear();
          const codeText = $createTextNode("seed ");
          code.append(codeText);
          if (focusTarget === "plain") plainText.select(5, 5);
          else codeText.select(5, 5);
        }, { discrete: true });
        await Promise.resolve();
      });
    };

    const anyMenuOpen = () =>
      document.querySelector(
        '[data-mega-content="wikilink-menu"], [data-mega-content="block-ref-menu"], [data-mega-content="embed-menu"], [data-mega-content="quick-command-menu"]',
      );

    for (const item of triggers) {
      await resetBlocks("plain");
      await waitFor(() => expect(anyMenuOpen()).toBeNull());
      wikilinkSearch.mockClear();
      blockRefSearch.mockClear();
      embedSearch.mockClear();

      await typeCharByChar(editor, item.input);
      await waitFor(() => expect(document.querySelector(`[data-mega-content="${item.menu}"]`)).not.toBeNull());
      if (item.spy !== null) {
        await waitFor(() => expect(item.spy).toHaveBeenCalledWith(item.expectedQuery));
      }

      await resetBlocks("code");
      await waitFor(() => expect(anyMenuOpen()).toBeNull());
      wikilinkSearch.mockClear();
      blockRefSearch.mockClear();
      embedSearch.mockClear();

      const beforeCodeText = serializedText(findSerializedBlock(editorJson(editor), "codeblk00001"));
      for (const ch of item.input) {
        await typeCharByChar(editor, ch);
        expect(anyMenuOpen()).toBeNull();
      }
      await act(async () => { await Promise.resolve(); });

      const afterCodeText = serializedText(findSerializedBlock(editorJson(editor), "codeblk00001"));
      expect(afterCodeText).toBe(beforeCodeText + item.input);
      expect(document.querySelector(`[data-mega-content="${item.menu}"]`)).toBeNull();
      expect(anyMenuOpen()).toBeNull();
      if (item.spy !== null) {
        expect(item.spy).toHaveBeenCalledTimes(0);
      }
      expect(wikilinkSearch).toHaveBeenCalledTimes(0);
      expect(blockRefSearch).toHaveBeenCalledTimes(0);
      expect(embedSearch).toHaveBeenCalledTimes(0);
    }
  });

  it("RN-36-02 closes menus on entering an empty code block and discards stale cached or in-flight candidates", async () => {
    // Part ①: all four menus close immediately on entering an empty (0-child) code block,
    // and neither ArrowDown nor Enter is intercepted by the closed menu.
    {
      const part1Menus = [
        {
          kind: "wikilinks" as const,
          seedA: "[[Alpha",
          menu: "wikilink-menu",
          optionText: "Alpha Doc",
        },
        {
          kind: "blockRefs" as const,
          seedA: "((Alpha",
          menu: "block-ref-menu",
          optionText: "Alpha Block",
        },
        {
          kind: "embeds" as const,
          seedA: "{{Alpha",
          menu: "embed-menu",
          optionText: "Alpha Embed",
        },
        {
          kind: "quickCommands" as const,
          seedA: "/",
          menu: "quick-command-menu",
          optionText: "TODO",
        },
      ] as const;

      for (const spec of part1Menus) {
        const wikilinkSearch = vi.fn().mockResolvedValue([{ kind: "doc", targetTitle: "Alpha Doc", targetId: "doc-a" }]);
        const blockRefSearch = vi.fn().mockResolvedValue([
          { targetDocId: "doc-a", targetBlockId: "block-a", label: "Alpha Block", detail: "Doc A › Alpha Block" },
        ]);
        const embedSearch = vi.fn().mockResolvedValue([
          { kind: "page", targetDocId: "doc-a", label: "Alpha Embed", detail: "Alpha Embed" },
        ]);
        const json = seedDocument(() => {
          const plain = $createMegaBlock("text", "plaina000001");
          plain.append($createTextNode(spec.seedA));
          const emptyCode = $createMegaCodeBlock("emptycode001");
          $getRoot().append(plain, emptyCode);
        });
        let editor!: LexicalEditor;
        render(
          <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
            <MegaContentEditor
              blockRefs={spec.kind === "blockRefs" ? { labels: BLOCK_REF_LABELS, search: blockRefSearch } : undefined}
              embeds={spec.kind === "embeds" ? { labels: EMBED_LABELS, search: embedSearch } : undefined}
              initialStateJSON={json}
              placeholder=""
              preset="document"
              wikilinks={spec.kind === "wikilinks" ? { labels: WIKILINK_LABELS, search: wikilinkSearch } : undefined}
            >
              {spec.kind === "quickCommands" ? <QuickCommandsPlugin labels={QUICK_COMMAND_LABELS} /> : null}
              <EditorCapture onReady={(ready) => { editor = ready; }} />
            </MegaContentEditor>
          </QueryClientProvider>,
        );

        choose(editor, () => {
          const plain = $getRoot().getFirstChild();
          const text = $isMegaBlockNode(plain) ? plain.getFirstChild() : null;
          if ($isTextNode(text)) text.select(text.getTextContentSize(), text.getTextContentSize());
        });
        await waitFor(() => expect(document.querySelector(`[data-mega-content="${spec.menu}"]`)).not.toBeNull());
        await waitFor(() => expect(screen.getByText(spec.optionText)).toBeInTheDocument());

        // Move caret into the 0-child empty code block.
        choose(editor, () => {
          const emptyCode = $getRoot().getLastChild();
          if (!$isMegaCodeBlockNode(emptyCode)) throw new Error("expected empty code block");
          expect(emptyCode.getChildrenSize()).toBe(0);
          emptyCode.select(0, 0);
        });

        expect(document.querySelector(`[data-mega-content="${spec.menu}"]`)).toBeNull();
        const arrow = await pressArrowDown(editor);
        expect(arrow.handled).toBe(false);
        expect(arrow.defaultPrevented).toBe(false);

        await pressEnter(editor);
        const afterEnter = editorJson(editor);
        const savedPlain = findSerializedBlock(afterEnter, "plaina000001");
        const savedCode = findSerializedBlock(afterEnter, "emptycode001");
        expect(savedPlain.variant).toBe("text");
        expect(serializedText(savedPlain)).toBe(spec.seedA);
        expect(savedCode.children.some((child) => child.type === "linebreak")).toBe(true);
        expect(
          allSerializedNodes(afterEnter).some(
            (node) => node.type === "mega-ref" || node.type === "mega-block-ref" || node.type === "mega-embed",
          ),
        ).toBe(false);
        cleanup();
      }
    }

    // Part ②: three async menus × three isolated fixtures (sub-flows ①, ②, ③).
    type AsyncKind = "wikilinks" | "blockRefs" | "embeds";
    const asyncSpecs: ReadonlyArray<{
      kind: AsyncKind;
      nodeType: "mega-ref" | "mega-block-ref" | "mega-embed";
      prefix: string;
      menu: string;
      candidateA: unknown;
      candidateB: unknown;
      labelA: string;
      labelB: string;
      hasNodeForA: (json: EditorJson) => boolean;
      hasNodeForB: (json: EditorJson) => boolean;
    }> = [
      {
        kind: "wikilinks",
        nodeType: "mega-ref",
        prefix: "[[",
        menu: "wikilink-menu",
        candidateA: { kind: "doc", targetTitle: "Alpha", targetId: "doc-a" },
        candidateB: { kind: "doc", targetTitle: "Beta", targetId: "doc-b" },
        labelA: "Alpha",
        labelB: "Beta",
        hasNodeForA: (json) =>
          allSerializedNodes(json).some((node) => {
            if (node.type !== "mega-ref") return false;
            const ref = node.ref as { targetId?: string; targetTitle?: string } | undefined;
            return ref?.targetId === "doc-a" || ref?.targetTitle === "Alpha";
          }),
        hasNodeForB: (json) =>
          allSerializedNodes(json).some((node) => {
            if (node.type !== "mega-ref") return false;
            const ref = node.ref as { targetId?: string; targetTitle?: string } | undefined;
            return ref?.targetId === "doc-b" && ref?.targetTitle === "Beta";
          }),
      },
      {
        kind: "blockRefs",
        nodeType: "mega-block-ref",
        prefix: "((",
        menu: "block-ref-menu",
        candidateA: { targetDocId: "doc-a", targetBlockId: "block-a", label: "Alpha Block", detail: "Doc A › Alpha Block" },
        candidateB: { targetDocId: "doc-b", targetBlockId: "block-b", label: "Beta Block", detail: "Doc B › Beta Block" },
        labelA: "Alpha Block",
        labelB: "Beta Block",
        hasNodeForA: (json) =>
          allSerializedNodes(json).some(
            (node) =>
              node.type === "mega-block-ref" &&
              (node.blockRef as { targetBlockId?: string } | undefined)?.targetBlockId === "block-a",
          ),
        hasNodeForB: (json) =>
          allSerializedNodes(json).some(
            (node) =>
              node.type === "mega-block-ref" &&
              (node.blockRef as { targetBlockId?: string } | undefined)?.targetBlockId === "block-b",
          ),
      },
      {
        kind: "embeds",
        nodeType: "mega-embed",
        prefix: "{{",
        menu: "embed-menu",
        candidateA: { kind: "page", targetDocId: "doc-a", label: "Alpha Embed", detail: "Alpha Embed" },
        candidateB: { kind: "page", targetDocId: "doc-b", label: "Beta Embed", detail: "Beta Embed" },
        labelA: "Alpha Embed",
        labelB: "Beta Embed",
        hasNodeForA: (json) =>
          allSerializedNodes(json).some(
            (node) => node.type === "mega-embed" && node.targetDocId === "doc-a",
          ),
        hasNodeForB: (json) =>
          allSerializedNodes(json).some(
            (node) => node.type === "mega-embed" && node.targetDocId === "doc-b",
          ),
      },
    ];

    const mountAsyncFixture = (spec: (typeof asyncSpecs)[number], search: ReturnType<typeof vi.fn>) => {
      const json = seedDocument(() => {
        const plainA = $createMegaBlock("text", "plaina000001");
        plainA.append($createTextNode(`${spec.prefix}Alpha`));
        const emptyCode = $createMegaCodeBlock("emptycode001");
        const plainB = $createMegaBlock("text", "plainb000001");
        plainB.append($createTextNode(`${spec.prefix}Beta`));
        $getRoot().append(plainA, emptyCode, plainB);
      });
      let editor!: LexicalEditor;
      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MegaContentEditor
            blockRefs={spec.kind === "blockRefs" ? { labels: BLOCK_REF_LABELS, search: search as never } : undefined}
            embeds={spec.kind === "embeds" ? { labels: EMBED_LABELS, search: search as never } : undefined}
            initialStateJSON={json}
            placeholder=""
            preset="document"
            wikilinks={spec.kind === "wikilinks" ? { labels: WIKILINK_LABELS, search: search as never } : undefined}
          >
            <EditorCapture onReady={(ready) => { editor = ready; }} />
          </MegaContentEditor>
        </QueryClientProvider>,
      );
      const selectEndOf = (index: 0 | 2) => {
        choose(editor, () => {
          const block = $getRoot().getChildren()[index];
          const text = $isMegaBlockNode(block) ? block.getFirstChild() : null;
          if (!$isTextNode(text)) throw new Error(`expected text node in block ${index}`);
          text.select(text.getTextContentSize(), text.getTextContentSize());
        });
      };
      const selectEmptyCode = () => {
        choose(editor, () => {
          const code = $getRoot().getChildren()[1];
          if (!$isMegaCodeBlockNode(code)) throw new Error("expected empty code block");
          code.select(0, 0);
        });
      };
      return { editor, selectEndOf, selectEmptyCode };
    };

    for (const spec of asyncSpecs) {
      // Sub-flow ①: A resolved before moving into empty code block; during B pending window, A is not rendered and Enter inserts no A.
      {
        const deferredB = makeDeferred<readonly unknown[]>();
        const search = vi.fn((q: string) => (q === "Alpha" ? Promise.resolve([spec.candidateA]) : deferredB.promise));
        const { editor, selectEndOf, selectEmptyCode } = mountAsyncFixture(spec, search);

        selectEndOf(0);
        await waitFor(() => expect(screen.getByText(spec.labelA)).toBeInTheDocument());

        selectEmptyCode();
        expect(document.querySelector(`[data-mega-content="${spec.menu}"]`)).toBeNull();

        selectEndOf(2);
        await waitFor(() => expect(search).toHaveBeenCalledWith("Beta"));
        const menuEl = document.querySelector(`[data-mega-content="${spec.menu}"]`);
        expect(menuEl).not.toBeNull();
        expect(menuEl?.textContent).not.toContain(spec.labelA);
        const highlighted = menuEl?.querySelector('[aria-selected="true"]');
        expect(highlighted?.textContent ?? "").not.toContain(spec.labelA);

        await pressEnter(editor);
        expect(spec.hasNodeForA(editorJson(editor))).toBe(false);
        cleanup();
      }

      // Sub-flow ②: independent fixture; during B pending no key pressed; resolve B → only B listed, selecting inserts only B.
      {
        const deferredB = makeDeferred<readonly unknown[]>();
        const search = vi.fn((q: string) => (q === "Alpha" ? Promise.resolve([spec.candidateA]) : deferredB.promise));
        const { editor, selectEndOf, selectEmptyCode } = mountAsyncFixture(spec, search);

        selectEndOf(0);
        await waitFor(() => expect(screen.getByText(spec.labelA)).toBeInTheDocument());

        selectEmptyCode();
        expect(document.querySelector(`[data-mega-content="${spec.menu}"]`)).toBeNull();

        selectEndOf(2);
        await waitFor(() => expect(search).toHaveBeenCalledWith("Beta"));

        await act(async () => {
          deferredB.resolve([spec.candidateB]);
          await Promise.resolve();
        });
        const optionB = await screen.findByText(spec.labelB);
        expect(optionB).toBeInTheDocument();
        const menuEl = document.querySelector(`[data-mega-content="${spec.menu}"]`);
        const renderedOptions = [...(menuEl?.querySelectorAll('[role="option"]') ?? [])].map((el) => el.textContent);
        expect(renderedOptions).toEqual([spec.labelB]);
        expect(menuEl?.textContent).not.toContain(spec.labelA);

        // Select B via Enter (proving Enter genuinely selects the highlighted option for all three menus).
        await pressEnter(editor);
        const afterSelect = editorJson(editor);
        expect(allSerializedNodes(afterSelect).filter((node) => node.type === spec.nodeType)).toHaveLength(1);
        expect(spec.hasNodeForB(afterSelect)).toBe(true);
        expect(spec.hasNodeForA(afterSelect)).toBe(false);
        cleanup();
      }

      // Sub-flow ③: independent fixture; A stays pending when moving into empty code block → move to B (pending) → resolve A while B pending → A is never rendered and Enter inserts no A.
      {
        const deferredA = makeDeferred<readonly unknown[]>();
        const deferredB = makeDeferred<readonly unknown[]>();
        const search = vi.fn((q: string) => (q === "Alpha" ? deferredA.promise : deferredB.promise));
        const { editor, selectEndOf, selectEmptyCode } = mountAsyncFixture(spec, search);

        selectEndOf(0);
        await waitFor(() => expect(search).toHaveBeenCalledWith("Alpha"));

        selectEmptyCode();
        expect(document.querySelector(`[data-mega-content="${spec.menu}"]`)).toBeNull();

        selectEndOf(2);
        await waitFor(() => expect(search).toHaveBeenCalledWith("Beta"));

        await act(async () => {
          deferredA.resolve([spec.candidateA]);
          await Promise.resolve();
          await Promise.resolve();
        });

        const menuEl = document.querySelector(`[data-mega-content="${spec.menu}"]`);
        expect(menuEl).not.toBeNull();
        expect(menuEl?.textContent).not.toContain(spec.labelA);
        const highlighted = menuEl?.querySelector('[aria-selected="true"]');
        expect(highlighted?.textContent ?? "").not.toContain(spec.labelA);

        await pressEnter(editor);
        expect(spec.hasNodeForA(editorJson(editor))).toBe(false);
        cleanup();
      }
    }
  });

  it("RN-36-03 keeps comment and chat wikilink and block-ref menus working inside code blocks", async () => {
    const wikilinkBaseline = {
      root: {
        children: [
          {
            blockId: "codeblock001",
            children: [
              { detail: 0, format: 0, mode: "normal", style: "", text: "prefix ", type: "text", version: 1 },
              {
                ref: { kind: "doc", notation: "wikilink", targetId: "doc-1", targetTitle: "Roadmap" },
                type: "mega-ref",
                version: 1,
              },
            ],
            direction: null,
            format: "",
            indent: 0,
            language: "",
            type: "mega-code-block",
            version: 1,
          },
        ],
        direction: null,
        format: "",
        indent: 0,
        type: "root",
        version: 1,
      },
    };
    const blockRefBaseline = {
      root: {
        children: [
          {
            blockId: "codeblock001",
            children: [
              { detail: 0, format: 0, mode: "normal", style: "", text: "prefix ", type: "text", version: 1 },
              {
                blockRef: { label: "Target block", status: "ok", targetBlockId: "targetblk001", targetDocId: "doc-1" },
                type: "mega-block-ref",
                version: 1,
              },
            ],
            direction: null,
            format: "",
            indent: 0,
            language: "",
            type: "mega-code-block",
            version: 1,
          },
        ],
        direction: null,
        format: "",
        indent: 0,
        type: "root",
        version: 1,
      },
    };
    const expected = {
      comment: { wikilinks: wikilinkBaseline, blockRefs: blockRefBaseline },
      chat: { wikilinks: wikilinkBaseline, blockRefs: blockRefBaseline },
    } as const;

    for (const preset of ["comment", "chat"] as const) {
      for (const kind of ["wikilinks", "blockRefs"] as const) {
        const json = seedDocument(() => {
          const code = $createMegaCodeBlock("codeblock001");
          code.append($createTextNode("prefix "));
          $getRoot().append(code);
        });
        let editor!: LexicalEditor;
        const wikilinkSearch = vi.fn().mockResolvedValue([{ kind: "doc", targetTitle: "Roadmap", targetId: "doc-1" }]);
        const blockRefSearch = vi.fn().mockResolvedValue([
          { targetDocId: "doc-1", targetBlockId: "targetblk001", label: "Target block", detail: "Doc › Target block" },
        ]);
        render(
          <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
            <MegaContentEditor
              blockRefs={{ labels: BLOCK_REF_LABELS, search: blockRefSearch }}
              initialStateJSON={json}
              placeholder=""
              preset={preset}
              wikilinks={{ allowCreate: preset !== "chat", labels: WIKILINK_LABELS, search: wikilinkSearch }}
            >
              <EditorCapture onReady={(ready) => { editor = ready; }} />
            </MegaContentEditor>
          </QueryClientProvider>,
        );
        act(() => editor.update(() => {
          const text = $getRoot().getLastDescendant();
          if ($isTextNode(text)) {
            text.select(text.getTextContentSize(), text.getTextContentSize());
            const selection = $getSelection();
            if ($isRangeSelection(selection)) {
              selection.insertText(kind === "wikilinks" ? "[[Road" : "((Target");
            }
          }
        }, { discrete: true }));
        const expectedLabel = kind === "wikilinks" ? "Roadmap" : "Target block";
        const option = await screen.findByText(expectedLabel);
        expect(option).toBeInTheDocument();
        await act(async () => {
          option.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
          option.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
          await Promise.resolve();
        });
        expect(editor.getEditorState().toJSON()).toEqual(expected[preset][kind]);
        cleanup();
      }
    }
  });
});

describe("RN-41 ordered list input and preset gating", () => {
  const RN41_BASE_TEXT = (value: string) => ({
    detail: 0, format: 0, mode: "normal", style: "", text: value, type: "text", version: 1,
  });
  const RN41_BASE_BLOCK = (blockId: string, children: object[], listKind?: "ordered") => ({
    blockId,
    children,
    collapsed: false,
    direction: null,
    format: "",
    indent: 0,
    ...(listKind ? { listKind } : {}),
    type: "mega-block",
    variant: "text",
    version: 1,
  });

  // Recorded on unmodified pre-RN-41 baseline 4bac841585287cc041f10b3ca69619f68a32dc19.
  const PRESET_ENTER_BASELINE = {
    root: {
      children: [
        RN41_BASE_BLOCK("rn41base0001", [RN41_BASE_TEXT("第一块")]),
        RN41_BASE_BLOCK("rn41base0002", [RN41_BASE_TEXT("甲乙")], "ordered"),
        RN41_BASE_BLOCK("rn41new00001", [RN41_BASE_TEXT("丙丁")]),
      ],
      direction: null,
      format: "",
      indent: 0,
      type: "root",
      version: 1,
    },
  };

  // Recorded on unmodified pre-RN-41 baseline 4bac841585287cc041f10b3ca69619f68a32dc19.
  const PRESET_BACKSPACE_BASELINE = {
    root: {
      children: [
        RN41_BASE_BLOCK("rn41base0001", [RN41_BASE_TEXT("第一块甲乙丙丁")]),
      ],
      direction: null,
      format: "",
      indent: 0,
      type: "root",
      version: 1,
    },
  };

  it("RN-41-03 keeps Space after 1. unconsumed and listKind null on comment and chat presets", async () => {
    for (const preset of ["comment", "chat"] as const) {
      const json = seedDocument(() => {
        const block = $createMegaBlock("text", "rn41spc00001");
        block.append($createTextNode("1."));
        $getRoot().append(block);
      });
      const editor = mountEditor(preset, json);
      act(() => editor.update(() => {
        const block = $getRoot().getFirstChild();
        const text = $isMegaBlockNode(block) ? block.getFirstChild() : null;
        if ($isTextNode(text)) text.select(2, 2);
      }, { discrete: true }));
      const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: " " });
      await act(async () => {
        editor.dispatchCommand(KEY_SPACE_COMMAND, event);
        await Promise.resolve();
      });
      expect(event.defaultPrevented).toBe(false);
      editor.getEditorState().read(() => {
        const block = $getRoot().getFirstChild();
        if (!$isMegaBlockNode(block)) throw new Error("Expected block");
        expect($getMegaBlockInlineText(block)).toBe("1.");
        expect(block.getListKind()).toBeNull();
      });
      cleanup();
    }
  });

  it("RN-41-04 inherits ordered listKind on document Enter at line end and line middle while preserving sibling B", async () => {
    for (const position of ["end", "middle"] as const) {
      recordedBlockIds.queue = ["rn41new00001"];
      const json = seedDocument(() => {
        const blockA = $createMegaBlock("text", "rn41ordA0001", false, false, "ordered");
        blockA.append($createTextNode("abcd"));
        const blockB = $createMegaBlock("text", "rn41ordB0001");
        blockB.append($createTextNode("siblingB"));
        $getRoot().append(blockA, blockB);
      });
      const editor = mountEditor("document", json);
      act(() => editor.update(() => {
        const blockA = $getRoot().getFirstChild();
        const text = $isMegaBlockNode(blockA) ? blockA.getFirstChild() : null;
        if (!$isTextNode(text)) throw new Error("Expected block A text");
        const offset = position === "end" ? 4 : 2;
        text.select(offset, offset);
      }, { discrete: true }));

      await pressEnter(editor);

      if (position === "end") {
        // Verify structure & order & ordered inheritance before typing
        editor.getEditorState().read(() => {
          const children = $getRoot().getChildren();
          expect(children.map((node) => ($isMegaBlockNode(node) ? [node.getBlockId(), node.getListKind()] : []))).toEqual([
            ["rn41ordA0001", "ordered"],
            ["rn41new00001", "ordered"],
            ["rn41ordB0001", null],
          ]);
          const [a, created, b] = children as MegaBlockNode[];
          expect($getMegaBlockInlineText(a!)).toBe("abcd");
          expect($getMegaBlockInlineText(created!)).toBe("");
          expect($getMegaBlockInlineText(b!)).toBe("siblingB");
        });
        // Subsequent typing enters the newly created ordered block
        act(() => editor.update(() => {
          const selection = $getSelection();
          if (!$isRangeSelection(selection)) throw new Error("Expected caret in new block");
          selection.insertText("typed");
        }, { discrete: true }));
        editor.getEditorState().read(() => {
          const [a, created, b] = $getRoot().getChildren() as MegaBlockNode[];
          expect($getMegaBlockInlineText(a!)).toBe("abcd");
          expect($getMegaBlockInlineText(created!)).toBe("typed");
          expect(b!.getBlockId()).toBe("rn41ordB0001");
          expect($getMegaBlockInlineText(b!)).toBe("siblingB");
        });
      } else {
        editor.getEditorState().read(() => {
          const children = $getRoot().getChildren();
          expect(children.map((node) => ($isMegaBlockNode(node) ? [node.getBlockId(), node.getListKind()] : []))).toEqual([
            ["rn41ordA0001", "ordered"],
            ["rn41new00001", "ordered"],
            ["rn41ordB0001", null],
          ]);
          const [a, created, b] = children as MegaBlockNode[];
          expect($getMegaBlockInlineText(a!)).toBe("ab");
          expect($getMegaBlockInlineText(created!)).toBe("cd");
          expect(b!.getBlockId()).toBe("rn41ordB0001");
          expect($getMegaBlockInlineText(b!)).toBe("siblingB");
        });
      }
      cleanup();
    }
  });

  it("RN-41-10 keeps comment and chat Enter on an ordered second block equal to the pre-RN-41 baseline", async () => {
    for (const preset of ["comment", "chat"] as const) {
      recordedBlockIds.queue = ["rn41new00001"];
      const json = seedDocument(() => {
        const first = $createMegaBlock("text", "rn41base0001");
        first.append($createTextNode("第一块"));
        const second = $createMegaBlock("text", "rn41base0002", false, false, "ordered");
        second.append($createTextNode("甲乙丙丁"));
        $getRoot().append(first, second);
      });
      const editor = mountEditor(preset, json);
      act(() => editor.update(() => {
        const second = $getRoot().getChildren()[1];
        const text = $isMegaBlockNode(second) ? second.getFirstChild() : null;
        if ($isTextNode(text)) text.select(2, 2);
      }, { discrete: true }));
      await pressEnter(editor);
      expect(editor.getEditorState().toJSON()).toEqual(PRESET_ENTER_BASELINE);
      cleanup();
    }
  });

  it("RN-41-11 keeps comment and chat Backspace at start of an ordered second block equal to the pre-RN-41 baseline", async () => {
    for (const preset of ["comment", "chat"] as const) {
      recordedBlockIds.queue = [];
      const json = seedDocument(() => {
        const first = $createMegaBlock("text", "rn41base0001");
        first.append($createTextNode("第一块"));
        const second = $createMegaBlock("text", "rn41base0002", false, false, "ordered");
        second.append($createTextNode("甲乙丙丁"));
        $getRoot().append(first, second);
      });
      const editor = mountEditor(preset, json);
      act(() => editor.update(() => {
        const second = $getRoot().getChildren()[1];
        const text = $isMegaBlockNode(second) ? second.getFirstChild() : null;
        if ($isTextNode(text)) text.select(0, 0);
      }, { discrete: true }));
      const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Backspace" });
      await act(async () => {
        editor.dispatchCommand(KEY_BACKSPACE_COMMAND, event);
        await Promise.resolve();
      });
      expect(editor.getEditorState().toJSON()).toEqual(PRESET_BACKSPACE_BASELINE);
      cleanup();
    }
  });
});

describe("headless Roam enter-to-send mode", () => {
  it("sends on plain Enter, splits on Shift+Enter, and yields when typeahead is open", async () => {
    const json = seedDocument(() => {
      const block = $createMegaBlock("text", "roamchat0001");
      block.append($createTextNode("hello world"));
      $getRoot().append(block);
    });
    const onSend = vi.fn();
    let editor!: LexicalEditor;
    render(
      <MegaContentEditor
        headless
        initialStateJSON={json}
        onSend={onSend}
        placeholder="Message"
        preset="document"
        sendMode="enter"
      >
        <EditorCapture onReady={(ready) => { editor = ready; }} />
      </MegaContentEditor>,
    );

    act(() => editor.update(() => {
      const text = $getRoot().getFirstDescendant();
      if ($isTextNode(text)) text.select(5, 5);
    }, { discrete: true }));

    // Open typeahead marker should suppress Enter send.
    const menu = document.createElement("ul");
    menu.setAttribute("data-mega-typeahead", "open");
    document.body.appendChild(menu);
    await pressEnter(editor);
    expect(onSend).toHaveBeenCalledTimes(0);
    menu.remove();

    // Shift+Enter should insert a new Roam block instead of sending.
    await pressEnter(editor, { shiftKey: true });
    expect(onSend).toHaveBeenCalledTimes(0);
    editor.getEditorState().read(() => {
      expect(twoBlocks()).toHaveLength(2);
    });

    // Plain Enter should send when no typeahead menu is open.
    await pressEnter(editor);
    expect(onSend).toHaveBeenCalledTimes(1);
  });
});
