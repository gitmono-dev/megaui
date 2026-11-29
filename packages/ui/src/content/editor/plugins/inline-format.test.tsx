// @vitest-environment happy-dom
import { createHeadlessEditor } from "@lexical/headless";
import { act, cleanup, render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  $createLineBreakNode,
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  $isTextNode,
  COLLABORATION_TAG,
  UNDO_COMMAND,
  type LexicalEditor,
  type TextNode,
} from "lexical";
import { afterEach, describe, expect, it, vi } from "vitest";
import { $createMegaBlock, $createMegaCodeBlock, $isMegaBlockNode, type MegaBlockNode } from "@megaui/content";
import { isBlockId } from "@megaui/core";
import { useEffect } from "react";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { $createEditorRefNode } from "../nodes";
import { MegaContentEditor } from "../editor";
import { getContentPresetConfig } from "../preset";
import { registerInlineFormats } from "./inline-format";

const blockIds = { queue: [] as string[] };

vi.mock("@megaui/core", async () => {
  const actual = await vi.importActual<typeof import("@megaui/core")>("@megaui/core");
  return {
    ...actual,
    generateBlockId: () => blockIds.queue.shift() ?? actual.generateBlockId(),
  };
});

afterEach(() => { cleanup(); });

function editor(): LexicalEditor {
  const next = createHeadlessEditor({
    namespace: "rn02",
    nodes: [...getContentPresetConfig("document").nodes],
    onError: (error) => { throw error; },
  });
  registerInlineFormats(next);
  return next;
}

function typeChar(target: LexicalEditor, char: string) {
  target.update(() => {
    const selection = $getSelection();
    if (!$isRangeSelection(selection)) throw new Error("expected a caret");
    selection.insertText(char);
  }, { discrete: true });
  target.update(() => {}, { discrete: true });
}

function typeChars(target: LexicalEditor, text: string) {
  for (const char of text) typeChar(target, char);
}

function blockText(target: LexicalEditor): { text: string; format: number } {
  return target.getEditorState().read(() => {
    const block = $getRoot().getFirstChild();
    if (!$isElementNode(block) || (!$isMegaBlockNode(block) && block.getType() !== "mega-code-block")) throw new Error("block");
    const texts = block.getChildren().filter($isTextNode);
    const only = texts[0];
    return {
      text: block.getTextContent(),
      format: texts.length === 1 && only ? only.getFormat() : -1,
    };
  });
}

function seedEnd(target: LexicalEditor, text: string, format = 0) {
  target.update(() => {
    const block = $createMegaBlock("text", "seedblock0001");
    const node = $createTextNode(text);
    if (format) node.setFormat(format);
    block.append(node);
    $getRoot().append(block);
    node.select(node.getTextContentSize(), node.getTextContentSize());
  }, { discrete: true });
}

describe("RN-02 inline format", () => {
  it("RN-02-01 types the closing bold marker", () => {
    const target = editor();
    seedEnd(target, "**文字*");
    typeChar(target, "*");
    expect(blockText(target)).toEqual({ text: "文字", format: 1 });
  });

  it("RN-02-02 types the closing italic marker", () => {
    const target = editor();
    seedEnd(target, "__文字_");
    typeChar(target, "_");
    expect(blockText(target)).toEqual({ text: "文字", format: 2 });
  });

  it("RN-02-03 types the closing highlight marker", () => {
    const target = editor();
    seedEnd(target, "^^文字^");
    typeChar(target, "^");
    expect(blockText(target)).toEqual({ text: "文字", format: 128 });
  });

  it("RN-02-04 types the closing strikethrough marker", () => {
    const target = editor();
    seedEnd(target, "~~文字~");
    typeChar(target, "~");
    expect(blockText(target)).toEqual({ text: "文字", format: 4 });
  });

  it("RN-02-05 types the closing code marker", () => {
    const target = editor();
    seedEnd(target, "`文字");
    typeChar(target, "`");
    expect(blockText(target)).toEqual({ text: "文字", format: 16 });
  });

  it("RN-02-07 paste of the closing marker stays literal", () => {
    const target = editor();
    seedEnd(target, "__文字_");
    target.update(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) throw new Error("caret");
      selection.insertText("_");
    }, { discrete: true, tag: "paste" });
    target.update(() => {}, { discrete: true });
    expect(blockText(target)).toEqual({ text: "__文字__", format: 0 });
  });

  it("RN-02-09 typing inside inline code keeps the code format", () => {
    const target = editor();
    target.update(() => {
      const block = $createMegaBlock("text", "seedblock0001");
      const node = $createTextNode("前后");
      node.setFormat(16);
      block.append(node);
      $getRoot().append(block);
      node.select(1, 1);
    }, { discrete: true });
    typeChars(target, "__init__");
    target.getEditorState().read(() => {
      const block = $getRoot().getFirstChild() as MegaBlockNode;
      const texts = block.getChildren().filter($isTextNode);
      expect(texts.map((node) => node.getTextContent()).join("")).toBe("前__init__后");
      expect(texts.every((node) => node.getFormat() === 16)).toBe(true);
    });
  });

  it("RN-02-10 types a code span around underscores", () => {
    const target = editor();
    target.update(() => {
      const block = $createMegaBlock("text", "seedblock0001");
      $getRoot().append(block);
      block.selectStart();
    }, { discrete: true });
    typeChars(target, "`__init__`");
    expect(blockText(target)).toEqual({ text: "__init__", format: 16 });
  });

  it("RN-02-18 a collaboration update does not convert the marker", () => {
    const target = editor();
    seedEnd(target, "__文字_");
    target.update(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) throw new Error("caret");
      selection.insertText("_");
    }, { discrete: true, tag: COLLABORATION_TAG });
    target.update(() => {}, { discrete: true });
    expect(blockText(target)).toEqual({ text: "__文字__", format: 0 });
  });

  it("RN-02-19 keeps bold when the italic marker crosses nodes", () => {
    const target = editor();
    target.update(() => {
      const block = $createMegaBlock("text", "seedblock0001");
      const plain = $createTextNode("__甲");
      const strong = $createTextNode("乙_");
      strong.setFormat(1);
      block.append(plain, strong);
      $getRoot().append(block);
      strong.select(strong.getTextContentSize(), strong.getTextContentSize());
    }, { discrete: true });
    typeChar(target, "_");
    target.getEditorState().read(() => {
      const block = $getRoot().getFirstChild() as MegaBlockNode;
      const texts = block.getChildren().filter($isTextNode);
      expect(texts.map((node) => [node.getTextContent(), node.getFormat()])).toEqual([["甲", 2], ["乙", 3]]);
    });
  });

  it("RN-02-21 does not convert markers inside a code block", () => {
    const target = editor();
    target.update(() => {
      const code = $createMegaCodeBlock("codeblock0001");
      const text = $createTextNode("**文字*");
      code.append(text);
      $getRoot().append(code);
      text.select(text.getTextContentSize(), text.getTextContentSize());
    }, { discrete: true });
    typeChar(target, "*");
    target.getEditorState().read(() => {
      const code = $getRoot().getFirstChild();
      expect(code?.getTextContent()).toBe("**文字**");
      const text = $isElementNode(code) ? code.getFirstChild() : null;
      expect($isTextNode(text) && text.getFormat()).toBe(0);
    });
  });

  it.each([
    ["saved pair", "__init__ 和 __新_", "_", "__init__ 和 新", 0],
    ["typed suffix", "__init__", "x", "__init__x", 0],
  ] as const)("RN-02-24 %s does not rewrite an earlier literal pair", (_name, initial, typed, text, literalFormat) => {
    const target = editor();
    seedEnd(target, initial);
    typeChar(target, typed);
    target.getEditorState().read(() => {
      const block = $getRoot().getFirstChild() as MegaBlockNode;
      expect(block.getTextContent()).toBe(text);
      const head = block.getFirstChild();
      expect($isTextNode(head) && head.getTextContent().startsWith("__init__")).toBe(true);
      expect($isTextNode(head) && head.getFormat()).toBe(literalFormat);
    });
  });

  it("RN-02-24 deleting the suffix restores the literal pair", () => {
    const target = editor();
    seedEnd(target, "__init__x");
    target.update(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) throw new Error("caret");
      const node = selection.anchor.getNode();
      if (!$isTextNode(node)) throw new Error("text");
      const end = node.getTextContentSize();
      node.select(end - 1, end);
      node.setTextContent(node.getTextContent().slice(0, -1));
      node.select(end - 1, end - 1);
    }, { discrete: true });
    target.update(() => {}, { discrete: true });
    expect(blockText(target)).toEqual({ text: "__init__", format: 0 });
  });

  it.each([
    ["equals", "==文字=="],
    ["single star", "*文字*"],
    ["single underscore", "_文字_"],
  ] as const)("RN-02-25 %s stays literal", (_name, text) => {
    const target = editor();
    target.update(() => {
      const block = $createMegaBlock("text", "seedblock0001");
      $getRoot().append(block);
      block.selectStart();
    }, { discrete: true });
    typeChars(target, text);
    expect(blockText(target)).toEqual({ text, format: 0 });
  });

  it("RN-02-25 triple stars and underscores stay literal at both closing steps", () => {
    for (const marker of ["*", "_"] as const) {
      const target = editor();
      target.update(() => {
        const block = $createMegaBlock("text", "seedblock0001");
        $getRoot().append(block);
        block.selectStart();
      }, { discrete: true });
      const body = "文字";
      typeChars(target, marker.repeat(3) + body + marker.repeat(2));
      expect(blockText(target)).toEqual({ text: marker.repeat(3) + body + marker.repeat(2), format: 0 });
      typeChar(target, marker);
      expect(blockText(target)).toEqual({ text: marker.repeat(3) + body + marker.repeat(3), format: 0 });
    }
  });

  it.each([
    ["code between", () => {
      const block = $createMegaBlock("text", "seedblock0001");
      const code = $createTextNode("X");
      code.setFormat(16);
      block.append($createTextNode("__甲"), code, $createTextNode("乙_"));
      return block;
    }],
    ["other block", () => {
      const first = $createMegaBlock("text", "seedblock0001");
      first.append($createTextNode("__甲"));
      const second = $createMegaBlock("text", "seedblock0002");
      second.append($createTextNode("乙_"));
      return [first, second] as const;
    }],
    ["line break", () => {
      const block = $createMegaBlock("text", "seedblock0001");
      block.append($createTextNode("__甲"), $createLineBreakNode(), $createTextNode("乙_"));
      return block;
    }],
  ] as const)("RN-02-26 %s does not convert across a boundary", (_name, build) => {
    const target = editor();
    target.update(() => {
      const built = build();
      const blocks = Array.isArray(built) ? built : [built];
      for (const block of blocks) $getRoot().append(block);
      const last = $getRoot().getLastChild();
      const text = $isElementNode(last) ? last.getLastChild() : null;
      if ($isTextNode(text)) text.select(text.getTextContentSize(), text.getTextContentSize());
    }, { discrete: true });
    typeChar(target, "_");
    target.getEditorState().read(() => {
      if (_name === "other block") {
        const blocks = $getRoot().getChildren().filter($isMegaBlockNode);
        expect(blocks.map((block) => block.getBlockId())).toEqual(["seedblock0001", "seedblock0002"]);
        expect(blocks.map((block) => block.getTextContent())).toEqual(["__甲", "乙__"]);
        expect(blocks.every((block) => block.getFirstChild() && $isTextNode(block.getFirstChild()) && (block.getFirstChild() as TextNode).getFormat() === 0)).toBe(true);
        return;
      }
      const block = $getRoot().getFirstChild() as MegaBlockNode;
      const texts = block.getChildren().filter($isTextNode);
      expect(texts.map((node) => node.getTextContent())).toEqual(_name === "line break" ? ["__甲", "乙__"] : ["__甲", "X", "乙__"]);
      expect(texts.map((node) => node.getFormat())).toEqual(_name === "line break" ? [0, 0] : [0, 16, 0]);
      if (_name === "line break") expect(block.getChildren().some((node) => node.getType() === "linebreak")).toBe(true);
    });
  });
});

function Capture({ onReady }: { onReady: (ready: LexicalEditor) => void }) {
  const [current] = useLexicalComposerContext();
  useEffect(() => onReady(current), [current, onReady]);
  return null;
}

describe("RN-02 mounted editor", () => {
  it("RN-02-06 loading literal markers survives an autosave cycle", () => {
    vi.useFakeTimers();
    try {
      const initial = JSON.stringify({
        root: {
          type: "root", version: 1, direction: null, format: "", indent: 0,
          children: [{
            type: "mega-block", version: 1, blockId: "literalblock1", variant: "text", collapsed: false,
            direction: null, format: "", indent: 0,
            children: [{ type: "text", version: 1, text: "__init__ **保持**", detail: 0, format: 0, mode: "normal", style: "" }],
          }],
        },
      });
      let live!: LexicalEditor;
      const onAutoSave = vi.fn();
      render(<MegaContentEditor initialStateJSON={initial} onAutoSave={onAutoSave} placeholder="" preset="document">
        <Capture onReady={(ready) => { live = ready; }} />
      </MegaContentEditor>);
      act(() => { vi.advanceTimersByTime(2000); });
      expect(live.getEditorState().toJSON()).toEqual(JSON.parse(initial));
      const saved = onAutoSave.mock.calls.at(-1)?.[0] as string | undefined;
      if (saved) expect(saved).toBe(initial);
      expect(live.getEditorState().read(() => $getRoot().getTextContent())).toBe("__init__ **保持**");
    } finally {
      vi.useRealTimers();
    }
  });

  it("RN-02-13 one undo restores the literal markers", () => {
    let live!: LexicalEditor;
    render(<MegaContentEditor initialStateJSON='{"root":{"type":"root","version":1,"children":[{"type":"mega-block","version":1,"blockId":"seedblock0001","variant":"text","collapsed":false,"children":[{"type":"text","version":1,"text":"","detail":0,"format":0,"mode":"normal","style":""}],"direction":null,"format":"","indent":0}],"direction":null,"format":"","indent":0}}' placeholder="" preset="document">
      <Capture onReady={(ready) => { live = ready; }} />
    </MegaContentEditor>);
    act(() => live.update(() => {
      const block = $createMegaBlock("text", "seedblock0001");
      const text = $createTextNode("__文字_");
      block.append(text);
      $getRoot().clear().append(block);
      text.select(text.getTextContentSize(), text.getTextContentSize());
    }, { discrete: true }));
    typeChar(live, "_");
    expect(blockText(live)).toEqual({ text: "文字", format: 2 });
    act(() => { live.dispatchCommand(UNDO_COMMAND, undefined); });
    live.update(() => {}, { discrete: true });
    expect(blockText(live)).toEqual({ text: "__文字__", format: 0 });
  });
});

/** Happy-dom serves `import.meta.url` over http. A file URL is read as-is; otherwise the same relative path is resolved from this module. */
function readFixture(relative: string): unknown {
  const viaMeta = new URL(/* @vite-ignore */ relative, import.meta.url);
  const file = viaMeta.protocol === "file:"
    ? viaMeta
    : pathToFileURL(resolve(dirname(resolve(process.cwd(), decodeURIComponent(new URL(import.meta.url).pathname).replace(/^\//, ""))), relative));
  return JSON.parse(readFileSync(file, "utf8")) as unknown;
}

function paragraphCase(firstIsBlock: boolean, lastIsBlock: boolean) {
  const target = editor();
  const queue = lastIsBlock ? ["idblock00002"] : firstIsBlock ? ["idblock00002", "idblock00003"] : ["idblock00001", "idblock00002", "idblock00003"];
  blockIds.queue = queue;
  target.update(() => {
    const first = firstIsBlock ? $createMegaBlock("text", "idblock00001") : $createParagraphNode();
    first.append($createTextNode("甲"));
    const middle = $createParagraphNode();
    const strong = $createTextNode("乙");
    strong.setFormat(1);
    middle.append(strong, $createEditorRefNode({ kind: "doc", targetTitle: "指南", targetId: "doc-1" }));
    const last = lastIsBlock ? $createMegaBlock("text", "idblock00003") : $createParagraphNode();
    const tail = $createTextNode("__文字_");
    last.append(tail);
    $getRoot().append(first, middle, last);
    tail.select(tail.getTextContentSize(), tail.getTextContentSize());
  }, { discrete: true });
  typeChar(target, "_");
  return target;
}

it("RN-02-11 RN-02-20 normalizes root paragraphs and keeps the caret", () => {
  const exported = [false, true].map((firstIsBlock) => paragraphCase(firstIsBlock, false).getEditorState().toJSON());
  expect(exported[1]).toEqual(exported[0]);
  for (const firstIsBlock of [false, true]) {
    const target = paragraphCase(firstIsBlock, false);
    const json = target.getEditorState().toJSON();
    expect(json).toEqual(readFixture("../../../../../content/src/nodes/__fixtures__/inline-format-root-paragraphs-doc.json"));
    const ids = JSON.stringify(json).match(/"blockId":"([^"]+)"/g)?.map((item) => item.slice(11, -1)) ?? [];
    expect(ids.every((id) => isBlockId(id))).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
    target.getEditorState().read(() => {
      const selection = $getSelection();
      const third = $getRoot().getChildren()[2];
      if (!$isRangeSelection(selection) || !selection.isCollapsed()) throw new Error("expected a collapsed caret");
      expect(selection.anchor.getNode().getTextContent()).toBe("文字");
      expect(selection.anchor.offset).toBe(2);
      expect(third && selection.anchor.getNode().getParent()?.is(third)).toBe(true);
    });
  }
});

it("RN-02-23 normalizes a paragraph between existing blocks", () => {
  const target = paragraphCase(true, true);
  expect(target.getEditorState().toJSON()).toEqual(readFixture("../../../../../content/src/nodes/__fixtures__/inline-format-root-paragraphs-doc.json"));
});

it("RN-02-12 exports the six typed samples", () => {
  const target = editor();
  const samples = [
    ["boldblock001", "**粗体*", "*", "粗体"],
    ["italblock001", "__斜体_", "_", "斜体"],
    ["highblock001", "^^高亮^", "^", "高亮"],
    ["strikblock01", "~~删除线~", "~", "删除线"],
    ["codeblock001", "`__init__", "`", "__init__"],
    ["bothblock001", "", "_", "粗斜"],
  ] as const;
  target.update(() => {
    for (const [id, text] of samples) {
      const block = $createMegaBlock("text", id);
      if (id === "bothblock001") {
        const node = $createTextNode("__粗斜_");
        node.setFormat(1);
        block.append(node);
      } else {
        block.append($createTextNode(text));
      }
      $getRoot().append(block);
    }
  }, { discrete: true });
  for (const [id, , typed] of samples) {
    target.update(() => {
      const block = $getRoot().getChildren().find((node) => $isMegaBlockNode(node) && node.getBlockId() === id);
      const text = $isElementNode(block) ? block.getFirstChild() : null;
      if ($isTextNode(text)) text.select(text.getTextContentSize(), text.getTextContentSize());
    }, { discrete: true });
    typeChar(target, typed);
  }
  const json = target.getEditorState().toJSON();
  expect(json).toEqual(readFixture("../../../../../content/src/nodes/__fixtures__/inline-format-doc.json"));
  const ids = ["boldblock001", "italblock001", "highblock001", "strikblock01", "codeblock001", "bothblock001"];
  expect(ids.every((id) => isBlockId(id))).toBe(true);
  expect(new Set(ids).size).toBe(ids.length);
});
