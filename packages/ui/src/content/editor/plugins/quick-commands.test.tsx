// @vitest-environment happy-dom
import * as React from "react";
import { useEffect } from "react";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { $applyNodeReplacement, $createParagraphNode, $createTextNode, $getRoot, $getSelection, $isElementNode, $isParagraphNode, $isRangeSelection, $isTextNode, KEY_ARROW_DOWN_COMMAND, KEY_ENTER_COMMAND, type LexicalEditor, type LexicalNode, type TextNode } from "lexical";
import { LexicalComposer } from "@lexical/react/LexicalComposer";
import { RichTextPlugin } from "@lexical/react/LexicalRichTextPlugin";
import { ContentEditable } from "@lexical/react/LexicalContentEditable";
import { LexicalErrorBoundary } from "@lexical/react/LexicalErrorBoundary";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { $createMegaBlock, $createMegaCodeBlock, $createMegaHrBlock, $createMegaTableBlockWithEmptyGrid, $createOutlineTable, $createRoamMacro, $createRoamTable, $findMegaBlockById, $isMegaBlockNode, $isMegaCodeBlockNode, $setTableCellText, createEmptyMegaDocumentEditorStateJSON, NODES_CORE, type MegaBlockNode } from "@megaui/content";
import { isBlockId } from "@megaui/core";
import { MegaContentEditor } from "../editor";
import { $createEditorRefNode } from "../nodes";
import { EditorOutlineTableNode } from "../outline-table-node";
import { BlockFocusPlugin } from "./block-focus";
import { QuickCommandsPlugin, type QuickCommandsPluginLabels } from "./quick-commands";
import { ImagePlugin } from "./images";

type MenuSelect = (
  option: { readonly definition: { readonly action: string } },
  nodeToRemove: TextNode | null,
  closeMenu: () => void,
  matchingString: string,
) => void;

const captured = vi.hoisted(() => ({
  blockIds: [] as string[],
  onSelect: null as MenuSelect | null,
}));

vi.mock("@megaui/core", async () => {
  const actual = await vi.importActual<typeof import("@megaui/core")>("@megaui/core");
  return {
    ...actual,
    generateBlockId: () => captured.blockIds.shift() ?? actual.generateBlockId(),
  };
});

vi.mock("@lexical/react/LexicalTypeaheadMenuPlugin", async () => {
  const actual = await vi.importActual<typeof import("@lexical/react/LexicalTypeaheadMenuPlugin")>("@lexical/react/LexicalTypeaheadMenuPlugin");
  const react = await import("react");
  return {
    ...actual,
    LexicalTypeaheadMenuPlugin: (props: { onSelectOption?: MenuSelect }) => {
      if (props.onSelectOption) captured.onSelect = props.onSelectOption;
      return react.createElement(actual.LexicalTypeaheadMenuPlugin, props as never);
    },
  };
});

afterEach(cleanup);

function EditorCapture({ onReady }: { onReady: (editor: LexicalEditor) => void }): null {
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    onReady(editor);
  }, [editor, onReady]);
  return null;
}

const LABELS = {
  ariaLabel: "Quick commands",
  blockReference: "Block reference",
  pageReference: "Page reference",
  tagPage: "Tag page",
  todo: "TODO",
  table: "Table",
  image: "Image",
};

function seedText(editor: LexicalEditor, text: string): void {
  act(() => {
    editor.update(
      () => {
        const block = $getRoot().getFirstChild();
        if (!$isMegaBlockNode(block)) throw new Error("Expected the document seed block");
        block.clear();
        const node = $createTextNode(text);
        block.append(node);
        node.select(text.length, text.length);
      },
      { discrete: true },
    );
  });
}

function readFirstBlock(editor: LexicalEditor): { text: string; variant: MegaBlockNode["getVariant"] extends () => infer Variant ? Variant : never } {
  let result: { text: string; variant: MegaBlockNode["getVariant"] extends () => infer Variant ? Variant : never } | null = null;
  editor.getEditorState().read(() => {
    const candidate = $getRoot().getFirstChild();
    if ($isMegaBlockNode(candidate)) {
      result = { text: candidate.getTextContent(), variant: candidate.getVariant() };
    }
  });
  if (!result) throw new Error("Expected a MegaBlockNode");
  return result;
}

describe("QuickCommandsPlugin (/ typeahead)", () => {
  it.each(["TODO", "Table", "Image"] as const)("activates %s in a root paragraph without losing text", async (action) => {
    let editor!: LexicalEditor;
    render(
      <MegaContentEditor initialStateJSON={createEmptyMegaDocumentEditorStateJSON()} placeholder="Write" preset="document">
        <QuickCommandsPlugin labels={LABELS} />
        <ImagePlugin labels={{ dialog: "Insert image", url: "Image URL", alt: "Description", file: "Upload", insert: "Insert", cancel: "Cancel", invalid: "Invalid", uploading: "Uploading" }} upload={async () => "https://example.com/image.png"} onError={() => {}} />
        <EditorCapture onReady={(ready) => { editor = ready; }} />
      </MegaContentEditor>,
    );
    act(() => editor.update(() => {
      const text = $createTextNode("Existing /");
      $getRoot().clear().append($createParagraphNode().append(text));
      text.selectEnd();
    }, { discrete: true }));
    fireEvent.pointerDown(await screen.findByRole("option", { name: action }), { button: 0, pointerType: "mouse" });
    await waitFor(() => expect(readFirstBlock(editor).text).toBe("Existing "));
    if (action === "TODO") expect(readFirstBlock(editor).variant).toBe("todo");
    if (action === "Table") await waitFor(() => expect(editor.getRootElement()?.querySelectorAll("[data-mega-outline-table] td")).toHaveLength(4));
    if (action === "Table") {
      const json = JSON.stringify(editor.getEditorState().toJSON());
      expect(json).toContain('{{[[table]]}}');
      expect(json).not.toContain('"type":"mega-outline-table"');
    }
    if (action === "Image") await screen.findByRole("dialog", { name: "Insert image" });
  });
  it.each(["TODO", "Table", "Image"] as const)("activates %s with a pointer", async (action) => {
    let editor!: LexicalEditor;
    render(
      <MegaContentEditor initialStateJSON={createEmptyMegaDocumentEditorStateJSON()} placeholder="Write" preset="document">
        <QuickCommandsPlugin labels={LABELS} />
        <ImagePlugin labels={{ dialog: "Insert image", url: "Image URL", alt: "Description", file: "Upload", insert: "Insert", cancel: "Cancel", invalid: "Invalid", uploading: "Uploading" }} upload={async () => "https://example.com/image.png"} onError={() => {}} />
        <EditorCapture onReady={(ready) => { editor = ready; }} />
      </MegaContentEditor>,
    );
    seedText(editor, "/");
    fireEvent.pointerDown(await screen.findByRole("option", { name: action }), { button: 0, pointerType: "mouse" });
    if (action === "TODO") await waitFor(() => expect(readFirstBlock(editor).variant).toBe("todo"));
    if (action === "Table") await waitFor(() => expect(editor.getRootElement()?.querySelectorAll("[data-mega-outline-table] td")).toHaveLength(4));
    if (action === "Image") await screen.findByRole("dialog", { name: "Insert image" });
  });
  it("restores empty first-column lines when collaboration loads a table without running transforms", async () => {
    let editor!: LexicalEditor;
    render(
      <MegaContentEditor initialStateJSON={createEmptyMegaDocumentEditorStateJSON()} placeholder="Write" preset="document">
        <EditorCapture onReady={(ready) => { editor = ready; }} />
      </MegaContentEditor>,
    );
    act(() => editor.update(() => {
      const { table, source } = $createOutlineTable(2, 2, (id, sourceId) => new EditorOutlineTableNode(id, sourceId));
      $getRoot().clear().append(table, source);
    }, { discrete: true, skipTransforms: true, tag: "collaboration" }));
    await waitFor(() => expect(editor.getRootElement()?.querySelectorAll('[data-mega-table-source] > [data-mega-block] > p')).toHaveLength(2));
    const firstCell = screen.getByRole("textbox", { name: "Row 1, column 1" });
    expect(firstCell).not.toHaveAttribute("readonly");
    fireEvent.change(firstCell, { target: { value: "Restored first column" } });
    await waitFor(() => expect(editor.getRootElement()?.querySelector('[data-mega-table-source] > [data-mega-block] > p')).toHaveTextContent("Restored first column"));
  });

  it("opens Roam-style actions and leaves a page-reference trigger selected", async () => {
    let editor!: LexicalEditor;
    render(
      <MegaContentEditor initialStateJSON={createEmptyMegaDocumentEditorStateJSON()} placeholder="Write" preset="document">
        <QuickCommandsPlugin labels={LABELS} />
        <EditorCapture onReady={(readyEditor) => {
          editor = readyEditor;
        }} />
      </MegaContentEditor>,
    );

    seedText(editor, "/");

    await waitFor(() => expect(screen.getByRole("listbox", { name: "Quick commands" })).toBeInTheDocument());
    expect(screen.getByRole("option", { name: "TODO" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Page reference" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Block reference" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Tag page" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Table" })).toBeInTheDocument();

    const pageReference = screen.getByRole("option", { name: "Page reference" });
    await act(async () => {
      fireEvent.pointerDown(pageReference, { button: 0, pointerType: "mouse" });
    });

    expect(readFirstBlock(editor).text).toBe("[[");
  });

  it("turns the current block into a todo when Enter selects the first / command", async () => {
    let editor!: LexicalEditor;
    render(
      <MegaContentEditor initialStateJSON={createEmptyMegaDocumentEditorStateJSON()} placeholder="Write" preset="document">
        <QuickCommandsPlugin labels={LABELS} />
        <EditorCapture onReady={(readyEditor) => {
          editor = readyEditor;
        }} />
      </MegaContentEditor>,
    );

    seedText(editor, "/");
    await waitFor(() => expect(screen.getByRole("option", { name: "TODO" })).toBeInTheDocument());
    expect(screen.getByRole("option", { name: "TODO" })).toHaveAttribute("aria-selected", "true");

    await act(async () => {
      editor.dispatchCommand(KEY_ENTER_COMMAND, new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Enter" }));
    });

    expect(readFirstBlock(editor).variant).toBe("todo");
    expect(readFirstBlock(editor).text).toBe("");
  });

  it("turns / plus four ArrowDown presses into the block-reference trigger", async () => {
    let editor!: LexicalEditor;
    render(
      <MegaContentEditor initialStateJSON={createEmptyMegaDocumentEditorStateJSON()} placeholder="Write" preset="document">
        <QuickCommandsPlugin labels={LABELS} />
        <EditorCapture onReady={(readyEditor) => {
          editor = readyEditor;
        }} />
      </MegaContentEditor>,
    );

    seedText(editor, "/");
    await waitFor(() => expect(screen.getByRole("option", { name: "Block reference" })).toBeInTheDocument());

    await act(async () => {
      editor.dispatchCommand(KEY_ARROW_DOWN_COMMAND, new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "ArrowDown" }));
      editor.dispatchCommand(KEY_ARROW_DOWN_COMMAND, new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "ArrowDown" }));
      editor.dispatchCommand(KEY_ARROW_DOWN_COMMAND, new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "ArrowDown" }));
      editor.dispatchCommand(KEY_ARROW_DOWN_COMMAND, new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "ArrowDown" }));
      editor.dispatchCommand(KEY_ENTER_COMMAND, new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Enter" }));
    });

    expect(readFirstBlock(editor).text).toBe("((");
  });

  it("inserts an editable two-by-two table from the slash menu", async () => {
    let editor!: LexicalEditor;
    render(
      <MegaContentEditor initialStateJSON={createEmptyMegaDocumentEditorStateJSON()} placeholder="Write" preset="document">
        <QuickCommandsPlugin labels={LABELS} />
        <EditorCapture onReady={(readyEditor) => { editor = readyEditor; }} />
      </MegaContentEditor>,
    );
    seedText(editor, "/table");
    const option = await screen.findByRole("option", { name: "Table" });
    await act(async () => {
      fireEvent.pointerDown(option, { button: 0, pointerType: "mouse" });
    });
    await waitFor(() => expect(editor.getRootElement()?.querySelectorAll("[data-mega-outline-table] tr")).toHaveLength(2));
    expect(editor.getRootElement()?.querySelectorAll("[data-mega-outline-table] td")).toHaveLength(4);
    expect(editor.getRootElement()?.querySelectorAll("[data-mega-table-source] [data-mega-block]")).toHaveLength(4);
    const firstCell = screen.getByRole("textbox", { name: "Row 1, column 1" });
    await waitFor(() => expect(firstCell).toHaveFocus());
    fireEvent.change(firstCell, { target: { value: "Table edit" } });
    await waitFor(() => expect(editor.getRootElement()?.querySelector("[data-mega-table-source] [data-mega-block]")).toHaveTextContent("Table edit"));
    const sourceId = editor.getRootElement()?.querySelector<HTMLElement>("[data-mega-table-source]")?.dataset.blockId;
    act(() => editor.update(() => {
      const source = $findMegaBlockById(sourceId!);
      const row = source?.getChildren().find($isMegaBlockNode);
      if (row) $setTableCellText(row, "Outline edit");
    }, { discrete: true }));
    await waitFor(() => expect(firstCell).toHaveValue("Outline edit"));
    fireEvent.compositionStart(firstCell);
    fireEvent.change(firstCell, { target: { value: "中文输入" } });
    expect(editor.getRootElement()?.querySelector("[data-mega-table-source] [data-mega-block]")).toHaveTextContent("Outline edit");
    fireEvent.compositionEnd(firstCell);
    await waitFor(() => expect(editor.getRootElement()?.querySelector("[data-mega-table-source] [data-mega-block]")).toHaveTextContent("中文输入"));
    fireEvent.focus(firstCell);
    fireEvent.click(screen.getByRole("button", { name: "+ row" }));
    await waitFor(() => expect(editor.getRootElement()?.querySelectorAll("[data-mega-outline-table] tr")).toHaveLength(3));
    fireEvent.click(screen.getByRole("button", { name: "+ column" }));
    await waitFor(() => expect(editor.getRootElement()?.querySelectorAll("[data-mega-outline-table] tr:first-child td")).toHaveLength(3));
    fireEvent.click(screen.getByRole("button", { name: "Delete row" }));
    await waitFor(() => expect(editor.getRootElement()?.querySelectorAll("[data-mega-outline-table] tr")).toHaveLength(2));
    fireEvent.click(screen.getByRole("button", { name: "Delete column" }));
    await waitFor(() => expect(editor.getRootElement()?.querySelectorAll("[data-mega-outline-table] tr:first-child td")).toHaveLength(2));
    fireEvent.click(screen.getByRole("button", { name: "Delete table" }));
    await waitFor(() => expect(editor.getRootElement()?.querySelector("[data-mega-outline-table]")).not.toBeInTheDocument());
    expect(editor.getRootElement()?.querySelector("[data-mega-table-source]")).not.toBeInTheDocument();
  });

  const ORIGINAL_LABELS = ["TODO", "Table", "Image", "Page reference", "Block reference", "Tag page"] as const;
  const FULL_SLASH: QuickCommandsPluginLabels = {
    ...LABELS,
    heading1: "Heading 1",
    heading2: "Heading 2",
    heading3: "Heading 3",
    quote: "Quote",
  };

  function mountSlash(labels: QuickCommandsPluginLabels = FULL_SLASH): LexicalEditor {
    let editor!: LexicalEditor;
    render(
      <MegaContentEditor initialStateJSON={createEmptyMegaDocumentEditorStateJSON()} placeholder="Write" preset="document">
        <QuickCommandsPlugin labels={labels} />
        <EditorCapture onReady={(ready) => { editor = ready; }} />
      </MegaContentEditor>,
    );
    return editor;
  }

  function optionLabels(): string[] {
    return screen.getAllByRole("option").map((option) => option.getAttribute("aria-label") ?? "");
  }

  async function choose(name: string): Promise<void> {
    const option = await waitFor(() => {
      const match = screen.getAllByRole("option").find((item) => item.getAttribute("aria-label") === name);
      if (!match) throw new Error(`Missing slash option ${name}`);
      return match;
    });
    await act(async () => {
      fireEvent.pointerDown(option, { button: 0, pointerType: "mouse" });
    });
  }

  function textJSON(text: string, format = 0) {
    return { detail: 0, format, mode: "normal" as const, style: "", text, type: "text" as const, version: 1 };
  }

  function blockJSON(blockId: string, variant: string, children: readonly object[], collapsed = false) {
    return {
      blockId,
      children,
      collapsed,
      direction: null,
      format: "",
      indent: 0,
      type: "mega-block",
      variant,
      version: 1,
    };
  }

  function ownText(block: MegaBlockNode): string {
    return block.getChildren().filter((child) => !$isMegaBlockNode(child)).map((child) => child.getTextContent()).join("");
  }

  function childSnapshots(block: MegaBlockNode): Array<{ id: string; collapsed: boolean }> {
    return block.getChildren().filter($isMegaBlockNode).map((child) => ({ id: child.getBlockId(), collapsed: child.getCollapsed() }));
  }

  it("RN-03-01 shows only the heading and quote labels that were provided", async () => {
    const onlyHeading2: QuickCommandsPluginLabels = { ...LABELS, heading2: "Heading 2" };
    const headingAndQuote: QuickCommandsPluginLabels = { ...LABELS, heading2: "Heading 2", quote: "Quote" };
    const fixtures = [
      { labels: onlyHeading2, extra: ["Heading 2"] },
      { labels: headingAndQuote, extra: ["Heading 2", "Quote"] },
      { labels: FULL_SLASH, extra: ["Heading 1", "Heading 2", "Heading 3", "Quote"] },
    ];
    const seen: string[][] = [];
    for (const fixture of fixtures) {
      const editor = mountSlash(fixture.labels);
      seedText(editor, "/");
      await screen.findByRole("listbox", { name: "Quick commands" });
      seen.push(optionLabels().filter((label) => !ORIGINAL_LABELS.includes(label as typeof ORIGINAL_LABELS[number])));
      cleanup();
    }
    expect(seen[0]).toEqual(fixtures[0]?.extra);
    expect(seen[1]).toEqual(fixtures[1]?.extra);
    expect(seen[2]).toEqual(fixtures[2]?.extra);
  });

  it("RN-03-02 keeps the original six commands openable and filterable without new labels", async () => {
    const editor = mountSlash(LABELS);
    seedText(editor, "/");
    expect(await screen.findByRole("listbox", { name: "Quick commands" })).toBeInTheDocument();
    expect(optionLabels()).toEqual([...ORIGINAL_LABELS]);
    seedText(editor, "/tab");
    await waitFor(() => expect(optionLabels()).toEqual(["Table"]));
  });

  it("RN-03-03 sets h1, h2, h3, and quote from the slash menu", async () => {
    const cases = [
      { labels: FULL_SLASH, name: "Heading 1", variant: "h1" },
      { labels: { ...LABELS, heading2: "Heading 2" } satisfies QuickCommandsPluginLabels, name: "Heading 2", variant: "h2" },
      { labels: FULL_SLASH, name: "Heading 3", variant: "h3" },
      { labels: FULL_SLASH, name: "Quote", variant: "quote" },
    ] as const;
    const variants: string[] = [];
    for (const item of cases) {
      const editor = mountSlash(item.labels);
      seedText(editor, "/");
      await choose(item.name);
      variants.push(readFirstBlock(editor).variant);
      cleanup();
    }
    expect(variants[0]).toBe(cases[0].variant);
    expect(variants[1]).toBe(cases[1].variant);
    expect(variants[2]).toBe(cases[2].variant);
    expect(variants[3]).toBe(cases[3].variant);
  });

  it("RN-03-04 removes the query and every status macro, then matches the handwritten block", async () => {
    const editor = mountSlash();
    act(() => editor.update(() => {
      const block = $createMegaBlock("text", "parent000001");
      const query = $createTextNode("乙 /H");
      const bold = $createTextNode("丙");
      bold.setFormat("bold");
      const firstChild = $createMegaBlock("text", "childa000001", false);
      firstChild.append($createTextNode("子一"));
      const secondChild = $createMegaBlock("text", "childb000001", true);
      secondChild.append($createTextNode("子二"));
      block.append(
        $createTextNode("甲"),
        $createRoamMacro("{{[[TODO]]}}"),
        $createRoamMacro("{{[[DONE]]}}"),
        query,
        bold,
        $createEditorRefNode({ kind: "doc", targetTitle: "指南", targetId: "doc-guide" }),
        firstChild,
        secondChild,
      );
      $getRoot().clear().append(block);
      query.selectEnd();
    }, { discrete: true }));
    await choose("Heading 2");
    const expected = blockJSON("parent000001", "h2", [
      textJSON("甲乙 "),
      textJSON("丙", 1),
      { ref: { kind: "doc", targetTitle: "指南", targetId: "doc-guide" }, type: "mega-ref", version: 1 },
      blockJSON("childa000001", "text", [textJSON("子一")]),
      blockJSON("childb000001", "text", [textJSON("子二")], true),
    ]);
    const exported = editor.getEditorState().toJSON() as { root: { children: unknown[] } };
    expect(exported.root.children[0]).toEqual(expected);
  });

  it("RN-03-05 types the next character at the query and leaves nested blocks alone", async () => {
    const nested = () => {
      const open = $createMegaBlock("text", "childa000001", false);
      open.append($createTextNode("子一"));
      const folded = $createMegaBlock("text", "childb000001", true);
      folded.append($createTextNode("子二"));
      return [open, folded];
    };
    const typeX = (editor: LexicalEditor) => {
      act(() => editor.update(() => {
        const selection = $getSelection();
        if (!$isRangeSelection(selection)) throw new Error("Expected a collapsed caret");
        selection.insertText("X");
      }, { discrete: true }));
    };
    const read = (editor: LexicalEditor) => {
      let text = "";
      let children: Array<{ id: string; collapsed: boolean }> = [];
      editor.getEditorState().read(() => {
        const block = $getRoot().getFirstChild();
        if (!$isMegaBlockNode(block)) throw new Error("Expected the trigger block");
        text = ownText(block);
        children = childSnapshots(block);
      });
      return { text, children };
    };
    const expectedChildren = [
      { id: "childa000001", collapsed: false },
      { id: "childb000001", collapsed: true },
    ];

    const withTail = mountSlash();
    act(() => withTail.update(() => {
      const block = $createMegaBlock("text", "parent000001");
      const query = $createTextNode("甲 /H乙");
      block.append(query, ...nested());
      $getRoot().clear().append(block);
      query.select("甲 /H".length, "甲 /H".length);
    }, { discrete: true }));
    await choose("Heading 2");
    typeX(withTail);
    const tailed = read(withTail);
    cleanup();

    const onlyQuery = mountSlash();
    act(() => onlyQuery.update(() => {
      const block = $createMegaBlock("text", "parent000001");
      const query = $createTextNode("/H");
      block.append(query, ...nested());
      $getRoot().clear().append(block);
      query.selectEnd();
    }, { discrete: true }));
    await choose("Heading 2");
    typeX(onlyQuery);
    const emptied = read(onlyQuery);

    expect(tailed.text).toBe("甲 X乙");
    expect(tailed.children).toEqual(expectedChildren);
    expect(emptied.text).toBe("X");
    expect(emptied.children).toEqual(expectedChildren);
  });

  it("RN-03-06 promotes every root paragraph and matches the handwritten root", async () => {
    const pageRef = () => $createEditorRefNode({ kind: "doc", targetTitle: "指南", targetId: "doc-guide" });
    const boldLead = () => {
      const bold = $createTextNode("粗");
      bold.setFormat("bold");
      return bold;
    };
    const rootJSON = (children: readonly object[]) => ({
      root: { children, direction: null, format: "", indent: 0, type: "root", version: 1 },
    });
    const reference = {
      ref: { kind: "doc", targetTitle: "指南", targetId: "doc-guide" },
      type: "mega-ref",
      version: 1,
    };
    const cases = [
      {
        place: "paragraph" as const,
        expected: rootJSON([
          blockJSON("blockP000001", "text", [textJSON("甲")]),
          blockJSON("blockQ000001", "h2", [textJSON("段落 ")]),
          blockJSON("blockR000001", "text", [textJSON("粗", 1), reference]),
        ]),
      },
      {
        place: "block" as const,
        expected: rootJSON([
          blockJSON("blockP000001", "h2", [textJSON("甲 ")]),
          blockJSON("blockQ000001", "text", [textJSON("普通段")]),
          blockJSON("blockR000001", "text", [textJSON("粗", 1), reference]),
        ]),
      },
    ];
    const results: unknown[] = [];
    const blockIds: string[][] = [];
    for (const item of cases) {
      const editor = mountSlash();
      act(() => editor.update(() => {
        const outline = $createMegaBlock("text", "blockP000001");
        const outlineText = $createTextNode(item.place === "block" ? "甲 /H" : "甲");
        outline.append(outlineText);
        const paragraph = $createParagraphNode().append($createTextNode(item.place === "paragraph" ? "段落 /H" : "普通段"));
        const tail = $createParagraphNode().append(boldLead(), pageRef());
        $getRoot().clear().append(outline, paragraph, tail);
        const query = item.place === "block" ? outlineText : paragraph.getFirstChild();
        if (!$isTextNode(query)) throw new Error("Expected the query text");
        query.select(item.place === "block" ? "甲 /H".length : "段落 /H".length, item.place === "block" ? "甲 /H".length : "段落 /H".length);
      }, { discrete: true }));
      captured.blockIds.push("blockQ000001", "blockR000001");
      await choose("Heading 2");
      const exported = editor.getEditorState().toJSON();
      results.push(exported);
      const ids: string[] = [];
      const visit = (value: unknown) => {
        if (Array.isArray(value)) {
          value.forEach(visit);
          return;
        }
        if (!value || typeof value !== "object") return;
        const record = value as Record<string, unknown>;
        if (typeof record.blockId === "string") ids.push(record.blockId);
        Object.values(record).forEach(visit);
      };
      visit(exported);
      blockIds.push(ids);
      cleanup();
    }
    const firstCase = cases[0];
    const secondCase = cases[1];
    const firstIds = blockIds[0];
    const secondIds = blockIds[1];
    if (!firstCase || !secondCase || !firstIds || !secondIds) throw new Error("Expected both paragraph fixtures");
    expect(results[0]).toEqual(firstCase.expected);
    expect(firstIds.every((id) => isBlockId(id))).toBe(true);
    expect(new Set(firstIds).size).toBe(firstIds.length);
    expect(results[1]).toEqual(secondCase.expected);
    expect(secondIds.every((id) => isBlockId(id))).toBe(true);
    expect(new Set(secondIds).size).toBe(secondIds.length);
  });

  it("RN-03-07 leaves code blocks and nested table cells unchanged", () => {
    const selectHeading = (editor: LexicalEditor) => {
      const before = editor.getEditorState().toJSON();
      act(() => editor.update(() => {
        const query = $getRoot().getAllTextNodes().find((node) => node.getTextContent().includes("/H"));
        if (!query || !captured.onSelect) throw new Error("Expected the production select callback");
        captured.onSelect({ definition: { action: "heading2" } }, query, () => {}, "H");
      }, { discrete: true }));
      expect(editor.getEditorState().toJSON()).toEqual(before);
    };
    const codeEditor = mountSlash();
    act(() => codeEditor.update(() => {
      const code = $createMegaCodeBlock("codeblock001");
      code.append($createTextNode("保持 /H"));
      const outer = $createMegaBlock("text", "outerblock01");
      outer.append(code);
      $getRoot().clear().append($createParagraphNode().append($createTextNode("外面")), outer);
    }, { discrete: true }));
    selectHeading(codeEditor);
    cleanup();

    const tableEditor = mountSlash();
    act(() => tableEditor.update(() => {
      const table = $createMegaTableBlockWithEmptyGrid("tableblock01");
      const cell = table.getFirstDescendant();
      if (!$isElementNode(cell)) throw new Error("Expected the table cell paragraph");
      cell.append($createTextNode("格子 /H"));
      const outer = $createMegaBlock("text", "outerblock01");
      outer.append(table);
      $getRoot().clear().append($createParagraphNode().append($createTextNode("粗体").setFormat("bold")), outer);
    }, { discrete: true }));
    selectHeading(tableEditor);
  });

  it("RN-03-10 places provided headings and quotes after the original six, in order", async () => {
    const onlyHeading2: QuickCommandsPluginLabels = { ...LABELS, heading2: "Heading 2" };
    const headingAndQuote: QuickCommandsPluginLabels = { ...LABELS, heading2: "Heading 2", quote: "Quote" };
    const fixtures = [
      { labels: onlyHeading2, labelsInOrder: [...ORIGINAL_LABELS, "Heading 2"] },
      { labels: headingAndQuote, labelsInOrder: [...ORIGINAL_LABELS, "Heading 2", "Quote"] },
      { labels: FULL_SLASH, labelsInOrder: [...ORIGINAL_LABELS, "Heading 1", "Heading 2", "Heading 3", "Quote"] },
    ];
    const seen: string[][] = [];
    for (const fixture of fixtures) {
      const editor = mountSlash(fixture.labels);
      seedText(editor, "/");
      await screen.findByRole("listbox", { name: "Quick commands" });
      seen.push(optionLabels());
      cleanup();
    }
    expect(seen[0]).toEqual(fixtures[0]?.labelsInOrder);
    expect(seen[1]).toEqual(fixtures[1]?.labelsInOrder);
    expect(seen[2]).toEqual(fixtures[2]?.labelsInOrder);
  });

  it("leaves a wikilink, embed, block reference, or autolink remainder unchanged", () => {
    const refuse = (build: (query: TextNode) => void) => {
      const editor = mountSlash();
      act(() => editor.update(() => {
        const block = $createMegaBlock("text", "parent000001");
        const query = $createTextNode("/H");
        query.setFormat("bold");
        block.append(query);
        build(query);
        $getRoot().clear().append($createParagraphNode().append($createTextNode("外面")), block);
      }, { discrete: true }));
      const before = editor.getEditorState().toJSON();
      act(() => editor.update(() => {
        const block = $getRoot().getLastChild();
        const query = $isMegaBlockNode(block) ? block.getChildren().find((child) => $isTextNode(child) && child.hasFormat("bold")) : null;
        if (!$isTextNode(query) || !captured.onSelect) throw new Error("Expected the bold query");
        captured.onSelect({ definition: { action: "heading1" } }, query, () => {}, "H");
      }, { discrete: true }));
      expect(editor.getEditorState().toJSON()).toEqual(before);
      editor.getEditorState().read(() => {
        expect($isParagraphNode($getRoot().getFirstChild())).toBe(true);
      });
      cleanup();
    };
    refuse((query) => { query.insertAfter($createTextNode("[[指南]]")); });
    refuse((query) => { query.insertAfter($createTextNode("{{embed: [[指南]]}}")); });
    refuse((query) => {
      query.insertBefore($createTextNode("((abcdef"));
      query.insertAfter($createTextNode("ghijkl))"));
    });
    refuse((query) => { query.insertAfter($createTextNode("https://example.com")); });
  });

  const DIVIDER_LABELS: QuickCommandsPluginLabels = { ...FULL_SLASH, divider: "分割线" };

  function readDividerFixture(): unknown {
    const relative = "../../../../../content/src/nodes/__fixtures__/divider-doc.json";
    const viaMeta = new URL(/* @vite-ignore */ relative, import.meta.url);
    const file = viaMeta.protocol === "file:"
      ? viaMeta
      : pathToFileURL(resolve(dirname(resolve(process.cwd(), decodeURIComponent(new URL(import.meta.url).pathname).replace(/^\//, ""))), relative));
    return JSON.parse(readFileSync(file, "utf8")) as unknown;
  }

  function rootChildren(editor: LexicalEditor): unknown[] {
    return (editor.getEditorState().toJSON() as { root: { children: unknown[] } }).root.children;
  }

  function typeChar(editor: LexicalEditor, value: string): void {
    act(() => editor.update(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) throw new Error("Expected a collapsed caret");
      selection.insertText(value);
    }, { discrete: true }));
  }

  function mountFocused(blockId: string): LexicalEditor {
    let editor!: LexicalEditor;
    render(
      <div data-mega-content="outliner">
        <MegaContentEditor initialStateJSON={createEmptyMegaDocumentEditorStateJSON()} placeholder="Write" preset="document">
          <BlockFocusPlugin blockId={blockId} onExit={() => {}} />
          <QuickCommandsPlugin labels={DIVIDER_LABELS} />
          <EditorCapture onReady={(ready) => { editor = ready; }} />
        </MegaContentEditor>
      </div>,
    );
    return editor;
  }

  function blockIdsIn(value: unknown): string[] {
    const ids: string[] = [];
    const visit = (node: unknown) => {
      if (Array.isArray(node)) {
        node.forEach(visit);
        return;
      }
      if (!node || typeof node !== "object") return;
      const record = node as Record<string, unknown>;
      if (typeof record.blockId === "string") ids.push(record.blockId);
      Object.values(record).forEach(visit);
    };
    visit(value);
    return ids;
  }

  it("RN-34-01 places the divider after quote only when its label is provided", async () => {
    const dividerOnly: QuickCommandsPluginLabels = { ...LABELS, divider: "分割线" };
    const fixtures = [
      { labels: FULL_SLASH, labelsInOrder: [...ORIGINAL_LABELS, "Heading 1", "Heading 2", "Heading 3", "Quote"] },
      { labels: dividerOnly, labelsInOrder: [...ORIGINAL_LABELS, "分割线"] },
      { labels: DIVIDER_LABELS, labelsInOrder: [...ORIGINAL_LABELS, "Heading 1", "Heading 2", "Heading 3", "Quote", "分割线"] },
    ];
    const seen: string[][] = [];
    for (const fixture of fixtures) {
      const editor = mountSlash(fixture.labels);
      seedText(editor, "/");
      await screen.findByRole("listbox", { name: "Quick commands" });
      seen.push(optionLabels());
      cleanup();
    }
    const hidden = seen[0];
    const onlyDivider = seen[1];
    const afterQuote = seen[2];
    const hiddenExpected = fixtures[0];
    const onlyExpected = fixtures[1];
    const afterExpected = fixtures[2];
    if (!hidden || !onlyDivider || !afterQuote || !hiddenExpected || !onlyExpected || !afterExpected) throw new Error("Expected three divider menus");
    expect(hidden).toEqual(hiddenExpected.labelsInOrder);
    expect(hidden.includes("分割线")).toBe(false);
    expect(onlyDivider).toEqual(onlyExpected.labelsInOrder);
    expect(afterQuote).toEqual(afterExpected.labelsInOrder);
    expect(afterQuote.at(-2)).toBe("Quote");
    expect(afterQuote.at(-1)).toBe("分割线");
  });

  it("RN-34-02 keeps the trigger block and inserts the divider after it", async () => {
    const cases = [
      { text: "已有文字 /分割", child: false, expectedText: "已有文字 " },
      { text: "/分割", child: false, expectedText: "" },
      { text: "/分割", child: true, expectedText: "" },
    ];
    const results: Array<{ id: string; text: string; previousIsTrigger: boolean; childId: string | null }> = [];
    for (const item of cases) {
      const editor = mountSlash(DIVIDER_LABELS);
      act(() => editor.update(() => {
        const block = $createMegaBlock("text", "parent000001");
        const query = $createTextNode(item.text);
        block.append(query);
        if (item.child) {
          const child = $createMegaBlock("text", "childC000001");
          child.append($createTextNode("丙"));
          block.append(child);
        }
        $getRoot().clear().append(block);
        query.selectEnd();
      }, { discrete: true }));
      await choose("分割线");
      editor.getEditorState().read(() => {
        const trigger = $getRoot().getFirstChild();
        if (!$isMegaBlockNode(trigger)) throw new Error("Expected the trigger block");
        const hr = trigger.getNextSibling();
        const child = trigger.getChildren().find($isMegaBlockNode) ?? null;
        results.push({
          id: trigger.getBlockId(),
          text: ownText(trigger),
          previousIsTrigger: hr?.getType() === "mega-hr-block" && hr.getPreviousSibling() === trigger,
          childId: child?.getBlockId() ?? null,
        });
      });
      cleanup();
    }
    const withText = results[0];
    const empty = results[1];
    const nested = results[2];
    if (!withText || !empty || !nested) throw new Error("Expected three divider results");
    expect(withText).toEqual({ id: "parent000001", text: "已有文字 ", previousIsTrigger: true, childId: null });
    expect(empty).toEqual({ id: "parent000001", text: "", previousIsTrigger: true, childId: null });
    expect(nested).toEqual({ id: "parent000001", text: "", previousIsTrigger: true, childId: "childC000001" });
  });

  it("RN-34-03 types into the following plain text block", async () => {
    const results: Array<{ sequence: string[]; text: string; childId: string; collapsed: boolean }> = [];
    for (const folded of [false, true]) {
      const editor = mountSlash(DIVIDER_LABELS);
      act(() => editor.update(() => {
        const trigger = $createMegaBlock("text", "trigger00001");
        const query = $createTextNode("/分割");
        trigger.append(query);
        const next = $createMegaBlock("text", "nextblock0001");
        if (!folded) next.append($createTextNode("后缀"));
        const child = $createMegaBlock("text", "child0000001", folded);
        child.append($createTextNode("子"));
        next.append(child);
        $getRoot().clear().append(trigger, next);
        query.selectEnd();
      }, { discrete: true }));
      await choose("分割线");
      typeChar(editor, "X");
      editor.getEditorState().read(() => {
        const children = $getRoot().getChildren();
        const next = children[2];
        if (!$isMegaBlockNode(next)) throw new Error("Expected the original successor");
        const child = next.getChildren().find($isMegaBlockNode);
        results.push({
          sequence: children.map((child) => child.getType()),
          text: ownText(next),
          childId: child?.getBlockId() ?? "",
          collapsed: child?.getCollapsed() ?? false,
        });
      });
      cleanup();
    }
    const written = results[0];
    const empty = results[1];
    if (!written || !empty) throw new Error("Expected both successor fixtures");
    expect(written).toEqual({ sequence: ["mega-block", "mega-hr-block", "mega-block"], text: "X后缀", childId: "child0000001", collapsed: false });
    expect(empty).toEqual({ sequence: ["mega-block", "mega-hr-block", "mega-block"], text: "X", childId: "child0000001", collapsed: true });
  });

  it("RN-34-04 creates a text block when the successor cannot hold the caret", async () => {
    const successors: Array<() => LexicalNode | null> = [
      () => null,
      () => $createRoamTable(2, 2).source,
      () => $applyNodeReplacement(new EditorOutlineTableNode("outlinelea01", "sourcesourc1")),
      () => {
        const code = $createMegaCodeBlock("codeleaf0001");
        code.append($createTextNode("code"));
        return code;
      },
      () => $createMegaHrBlock("hrleaf000001"),
    ];
    const preserved: unknown[][] = [];
    const inserted: string[] = [];
    for (const build of successors) {
      const editor = mountSlash(DIVIDER_LABELS);
      act(() => editor.update(() => {
        const trigger = $createMegaBlock("text", "trigger00001");
        const query = $createTextNode("/分割");
        trigger.append(query);
        const successor = build();
        $getRoot().clear().append(trigger);
        if (successor) trigger.insertAfter(successor);
        query.selectEnd();
      }, { discrete: true }));
      const beforeTail = rootChildren(editor).slice(1);
      await choose("分割线");
      typeChar(editor, "Z");
      const after = rootChildren(editor);
      preserved.push(after.slice(after.length - beforeTail.length));
      const created = after[2] as { type?: string; children?: Array<{ text?: string }> } | undefined;
      inserted.push(`${after.map((child) => (child as { type?: string }).type).join(",")}|${created?.type ?? ""}|${created?.children?.map((child) => child.text ?? "").join("") ?? ""}|${JSON.stringify(beforeTail) === JSON.stringify(after.slice(after.length - beforeTail.length))}`);
      expect(after.slice(after.length - beforeTail.length)).toEqual(beforeTail);
      cleanup();
    }
    expect(inserted).toEqual([
      "mega-block,mega-hr-block,mega-block|mega-block|Z|true",
      "mega-block,mega-hr-block,mega-block,mega-block|mega-block|Z|true",
      "mega-block,mega-hr-block,mega-block,mega-outline-table|mega-block|Z|true",
      "mega-block,mega-hr-block,mega-block,mega-code-block|mega-block|Z|true",
      "mega-block,mega-hr-block,mega-block,mega-hr-block|mega-block|Z|true",
    ]);
    expect(preserved).toHaveLength(5);
  });

  it("RN-34-05 promotes every root paragraph before inserting the divider", async () => {
    const editor = mountSlash(DIVIDER_LABELS);
    act(() => editor.update(() => {
      const trigger = $createParagraphNode().append($createTextNode("/分割"));
      const other = $createParagraphNode().append($createTextNode("其它"));
      $getRoot().clear().append(trigger, other);
      const query = trigger.getFirstChild();
      if (!$isTextNode(query)) throw new Error("Expected the query");
      query.selectEnd();
    }, { discrete: true }));
    await choose("分割线");
    const children = rootChildren(editor) as Array<{ type?: string }>;
    expect(children.every((child) => child.type !== "paragraph")).toBe(true);
    expect(children.map((child) => child.type)).toEqual(["mega-block", "mega-hr-block", "mega-block"]);
  });

  it("RN-34-06 leaves code blocks and nested table cells unchanged", () => {
    const selectDivider = (editor: LexicalEditor) => {
      const before = editor.getEditorState().toJSON();
      act(() => editor.update(() => {
        const query = $getRoot().getAllTextNodes().find((node) => node.getTextContent().includes("/分割"));
        if (!query || !captured.onSelect) throw new Error("Expected the production select callback");
        captured.onSelect({ definition: { action: "divider" } }, query, () => {}, "分割");
      }, { discrete: true }));
      expect(editor.getEditorState().toJSON()).toEqual(before);
    };
    const codeEditor = mountSlash(DIVIDER_LABELS);
    act(() => codeEditor.update(() => {
      const code = $createMegaCodeBlock("codeblock001");
      code.append($createTextNode("保持 /分割"));
      const outer = $createMegaBlock("text", "outerblock01");
      outer.append(code);
      $getRoot().clear().append($createParagraphNode().append($createTextNode("外面")), outer);
    }, { discrete: true }));
    selectDivider(codeEditor);
    cleanup();

    const tableEditor = mountSlash(DIVIDER_LABELS);
    act(() => tableEditor.update(() => {
      const table = $createMegaTableBlockWithEmptyGrid("tableblock01");
      const cell = table.getFirstDescendant();
      if (!$isElementNode(cell)) throw new Error("Expected the table cell paragraph");
      cell.append($createTextNode("格子 /分割"));
      const outer = $createMegaBlock("text", "outerblock01");
      outer.append(table);
      $getRoot().clear().append($createParagraphNode().append($createTextNode("粗体").setFormat("bold")), outer);
    }, { discrete: true }));
    selectDivider(tableEditor);
  });

  it("RN-34-07 hides the divider on the focused block and on its ancestor", async () => {
    const seen: string[][] = [];
    for (const focusId of ["blockA000001", "blockB000001"]) {
      const editor = mountFocused(focusId);
      act(() => editor.update(() => {
        const parent = $createMegaBlock("text", "blockA000001");
        const child = $createMegaBlock("text", "blockB000001");
        child.append($createTextNode("乙"));
        parent.append($createTextNode("甲 /"), child);
        $getRoot().clear().append(parent);
      }, { discrete: true }));
      act(() => editor.update(() => {
        const parent = $getRoot().getFirstChild();
        const text = $isMegaBlockNode(parent) ? parent.getFirstChild() : null;
        if (!$isTextNode(text)) throw new Error("Expected the ancestor row");
        text.selectEnd();
      }, { discrete: true }));
      await screen.findByRole("option", { name: "TODO" });
      seen.push(optionLabels());
      cleanup();
    }
    const target = seen[0];
    const ancestor = seen[1];
    if (!target || !ancestor) throw new Error("Expected both focused menus");
    expect(target.includes("TODO")).toBe(true);
    expect(target.includes("分割线")).toBe(false);
    expect(ancestor.includes("TODO")).toBe(true);
    expect(ancestor.includes("分割线")).toBe(false);
  });

  it("RN-34-08 inserts the divider inside the focused subtree", async () => {
    const editor = mountFocused("blockA000001");
    act(() => editor.update(() => {
      const parent = $createMegaBlock("text", "blockA000001");
      parent.append($createTextNode("甲"));
      const child = $createMegaBlock("text", "blockB000001");
      const query = $createTextNode("/分割");
      child.append(query);
      parent.append(child);
      $getRoot().clear().append(parent);
      query.selectEnd();
    }, { discrete: true }));
    await screen.findByRole("option", { name: "分割线" });
    await choose("分割线");
    typeChar(editor, "X");
    editor.getEditorState().read(() => {
      const parent = $getRoot().getFirstChild();
      if (!$isMegaBlockNode(parent) || parent.getBlockId() !== "blockA000001") throw new Error("Expected the focus target");
      expect(parent.getChildren().some((child) => child.getType() === "mega-hr-block")).toBe(true);
      const holder = parent.getChildren().find((child) => $isMegaBlockNode(child) && ownText(child).includes("X"));
      expect($isMegaBlockNode(holder)).toBe(true);
      expect(holder?.getParent()).toBe(parent);
    });
  });

  it("RN-34-09 offers the divider when the focus id is missing", async () => {
    const editor = mountFocused("missing00001");
    act(() => editor.update(() => {
      const block = $createMegaBlock("text", "blockP000001");
      const query = $createTextNode("/分割");
      block.append(query);
      $getRoot().clear().append(block);
      query.selectEnd();
    }, { discrete: true }));
    await screen.findByRole("option", { name: "分割线" });
    await choose("分割线");
    const children = rootChildren(editor) as Array<{ type?: string; blockId?: string }>;
    expect(children[0]?.blockId).toBe("blockP000001");
    expect(children[1]?.type).toBe("mega-hr-block");
  });

  it("RN-34-10 matches the handwritten divider document", async () => {
    const fixture = readDividerFixture();
    const editor = mountSlash(DIVIDER_LABELS);
    act(() => editor.update(() => {
      const block = $createMegaBlock("text", "blockP000001");
      const query = $createTextNode("甲 /分割");
      block.append(query);
      const bold = $createTextNode("粗");
      bold.setFormat("bold");
      $getRoot().clear().append(block, $createParagraphNode().append(bold));
      query.selectEnd();
    }, { discrete: true }));
    captured.blockIds.push("blockQ000001", "blockH000001");
    await choose("分割线");
    expect(editor.getEditorState().toJSON()).toEqual(fixture);
    const ids = blockIdsIn(fixture);
    expect(ids.every((id) => isBlockId(id))).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
  });

  const CODE_LABELS: QuickCommandsPluginLabels = { ...DIVIDER_LABELS, code: "Code block" };

  function readCodeBlockFixture(): unknown {
    const relative = "../../../../../content/src/nodes/__fixtures__/code-block-doc.json";
    const viaMeta = new URL(/* @vite-ignore */ relative, import.meta.url);
    const file = viaMeta.protocol === "file:"
      ? viaMeta
      : pathToFileURL(resolve(dirname(resolve(process.cwd(), decodeURIComponent(new URL(import.meta.url).pathname).replace(/^\//, ""))), relative));
    return JSON.parse(readFileSync(file, "utf8")) as unknown;
  }

  function mountBareSlash(labels: QuickCommandsPluginLabels = CODE_LABELS): LexicalEditor {
    let editor!: LexicalEditor;
    render(
      <LexicalComposer
        initialConfig={{
          namespace: "rn04-bare-slash",
          nodes: [...NODES_CORE],
          onError: (error) => { throw error; },
        }}
      >
        <RichTextPlugin contentEditable={<ContentEditable />} placeholder={null} ErrorBoundary={LexicalErrorBoundary} />
        <QuickCommandsPlugin labels={labels} />
        <EditorCapture onReady={(ready) => { editor = ready; }} />
      </LexicalComposer>,
    );
    return editor;
  }

  it("RN-04-01 places code block immediately after divider when both labels are provided", async () => {
    const editor = mountSlash(CODE_LABELS);
    seedText(editor, "/");
    await screen.findByRole("listbox", { name: "Quick commands" });
    const labels = optionLabels();
    const dividerIndex = labels.indexOf("分割线");
    expect(dividerIndex >= 0 && labels[dividerIndex + 1] === "Code block").toBe(true);
  });

  it("RN-04-02 reuses an empty trigger ID and keeps populated triggers intact", async () => {
    const rootJSON = (children: readonly object[]) => ({
      root: { children, direction: null, format: "", indent: 0, type: "root", version: 1 },
    });
    const codeBlockJSON = (blockId: string) => ({
      blockId,
      children: [],
      direction: null,
      format: "",
      indent: 0,
      language: "",
      type: "mega-code-block",
      version: 1,
    });
    const refJSON = {
      ref: { kind: "doc", targetId: "doc-guide", targetTitle: "指南" },
      type: "mega-ref",
      version: 1,
    };

    const fixtures = [
      {
        existingIds: new Set(["trigger00001", "child0000001"]),
        seed: (editor: LexicalEditor) => {
          act(() => editor.update(() => {
            const trigger = $createMegaBlock("text", "trigger00001");
            const lead = $createTextNode("前置 ");
            const ref = $createEditorRefNode({ kind: "doc", targetId: "doc-guide", targetTitle: "指南" });
            const query = $createTextNode(" /code");
            const child = $createMegaBlock("text", "child0000001");
            child.append($createTextNode("子块"));
            trigger.append(lead, ref, query, child);
            $getRoot().clear().append(trigger);
            query.selectEnd();
          }, { discrete: true }));
        },
        expected: (codeId: string) => rootJSON([
          blockJSON("trigger00001", "text", [textJSON("前置 "), refJSON, textJSON(" "), blockJSON("child0000001", "text", [textJSON("子块")])]),
          codeBlockJSON(codeId),
        ]),
      },
      {
        existingIds: new Set(["trigger00001", "siblingB0001"]),
        seed: (editor: LexicalEditor) => {
          act(() => editor.update(() => {
            const trigger = $createMegaBlock("text", "trigger00001");
            const query = $createTextNode("/code");
            trigger.append(query);
            const sibling = $createMegaBlock("text", "siblingB0001");
            sibling.append($createTextNode("同级"));
            $getRoot().clear().append(trigger, sibling);
            query.selectEnd();
          }, { discrete: true }));
        },
        expected: (codeId: string) => rootJSON([
          codeBlockJSON(codeId),
          blockJSON("siblingB0001", "text", [textJSON("同级")]),
        ]),
      },
      {
        existingIds: new Set(["trigger00001"]),
        seed: (editor: LexicalEditor) => {
          act(() => editor.update(() => {
            const trigger = $createMegaBlock("text", "trigger00001");
            const query = $createTextNode("/code");
            trigger.append(query);
            $getRoot().clear().append(trigger);
            query.selectEnd();
          }, { discrete: true }));
        },
        expected: (codeId: string) => rootJSON([
          codeBlockJSON(codeId),
        ]),
      },
    ] as const;

    for (const item of fixtures) {
      const editor = mountSlash(CODE_LABELS);
      item.seed(editor);
      await choose("Code block");
      const exported = editor.getEditorState().toJSON() as { root: { children: Array<{ blockId?: string; type?: string }> } };
      const inserted = exported.root.children.find((node) => node.type === "mega-code-block");
      const codeId = inserted?.blockId ?? "";
      expect(isBlockId(codeId)).toBe(true);
      if (item.existingIds.has("child0000001")) expect(item.existingIds.has(codeId)).toBe(false);
      else expect(codeId).toBe("trigger00001");
      expect(exported).toEqual(item.expected(codeId));
      let caretInNewCode = false;
      editor.getEditorState().read(() => {
        const selection = $getSelection();
        const anchor = $isRangeSelection(selection) && selection.isCollapsed() ? selection.anchor.getNode() : null;
        caretInNewCode = $isMegaCodeBlockNode(anchor) && anchor.getBlockId() === codeId;
      });
      expect(caretInNewCode).toBe(true);
      cleanup();
    }
  });

  it("RN-04-03 promotes every root paragraph and matches the handwritten code block fixture", async () => {
    const firstEditor = mountSlash(CODE_LABELS);
    act(() => firstEditor.update(() => {
      const existing = $createMegaBlock("text", "existing0001");
      existing.append($createTextNode("已有"));
      const triggerPara = $createParagraphNode();
      const query = $createTextNode("Existing /code");
      triggerPara.append(query);
      const tailPara = $createParagraphNode();
      tailPara.append($createTextNode("其它"));
      $getRoot().clear().append(existing, triggerPara, tailPara);
      query.selectEnd();
    }, { discrete: true }));
    await choose("Code block");
    const firstChildren = rootChildren(firstEditor) as Array<{
      blockId?: string;
      children?: Array<{ text?: string }>;
      language?: string;
      type?: string;
    }>;
    expect(firstChildren.map((child) => child.type)).toEqual(["mega-block", "mega-block", "mega-code-block", "mega-block"]);
    expect(firstChildren[0]?.blockId).toBe("existing0001");
    expect(firstChildren[1]?.children?.map((child) => child.text ?? "").join("")).toBe("Existing ");
    expect(firstChildren[2]?.language).toBe("");
    expect(firstChildren[2]?.children).toEqual([]);
    expect(firstChildren[3]?.children?.map((child) => child.text ?? "").join("")).toBe("其它");
    cleanup();

    const fixture = readCodeBlockFixture();
    const secondEditor = mountSlash(CODE_LABELS);
    act(() => secondEditor.update(() => {
      const block = $createMegaBlock("text", "blockP000001");
      const query = $createTextNode("甲 /code");
      block.append(query);
      const bold = $createTextNode("粗");
      bold.setFormat("bold");
      const ref = $createEditorRefNode({ kind: "doc", targetId: "doc-guide", targetTitle: "指南" });
      $getRoot().clear().append(block, $createParagraphNode().append(bold, ref));
      query.selectEnd();
    }, { discrete: true }));
    captured.blockIds.push("blockQ000001", "blockC000001");
    await choose("Code block");
    typeChar(secondEditor, "示例代码");
    expect(secondEditor.getEditorState().toJSON()).toEqual(fixture);
    const ids = blockIdsIn(fixture);
    expect(ids.every((id) => isBlockId(id))).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("RN-04-06 leaves code blocks and legacy table cells unchanged without promoting root paragraphs", () => {
    const selectCode = (editor: LexicalEditor) => {
      const before = editor.getEditorState().toJSON();
      act(() => editor.update(() => {
        const query = $getRoot().getAllTextNodes().find((node) => node.getTextContent().includes("/code"));
        if (!query || !captured.onSelect) throw new Error("Expected the production select callback");
        captured.onSelect({ definition: { action: "code" } }, query, () => {}, "code");
      }, { discrete: true }));
      expect(editor.getEditorState().toJSON()).toEqual(before);
    };

    const codeEditor = mountBareSlash(CODE_LABELS);
    act(() => codeEditor.update(() => {
      const code = $createMegaCodeBlock("codeblock001");
      code.append($createTextNode("保持 /code"));
      const outer = $createMegaBlock("text", "outerblock01");
      outer.append(code);
      const formattedPara = $createParagraphNode().append($createTextNode("外面").setFormat("bold"));
      $getRoot().clear().append(formattedPara, outer);
    }, { discrete: true }));
    selectCode(codeEditor);
    cleanup();

    const tableEditor = mountBareSlash(CODE_LABELS);
    act(() => tableEditor.update(() => {
      const table = $createMegaTableBlockWithEmptyGrid("tableblock01");
      const cell = table.getFirstDescendant();
      if (!$isElementNode(cell)) throw new Error("Expected the table cell paragraph");
      cell.append($createTextNode("格子 /code"));
      const outer = $createMegaBlock("text", "outerblock01");
      outer.append(table);
      const formattedPara = $createParagraphNode().append($createTextNode("粗体").setFormat("bold"));
      $getRoot().clear().append(formattedPara, outer);
    }, { discrete: true }));
    selectCode(tableEditor);
  });

  it("RN-04-09 appends code block as the seventh item when added to the original six labels", async () => {
    const editor = mountSlash({ ...LABELS, code: "Code block" });
    seedText(editor, "/");
    await screen.findByRole("listbox", { name: "Quick commands" });
    expect(optionLabels()).toEqual([...ORIGINAL_LABELS, "Code block"]);
  });

  it("RN-04-10 opens and filters without error and omits code block when its label is absent", async () => {
    const editor = mountSlash(LABELS);
    seedText(editor, "/");
    await screen.findByRole("listbox", { name: "Quick commands" });
    const allLabels = optionLabels();
    expect(allLabels).toEqual([...ORIGINAL_LABELS]);
    expect(allLabels.includes("Code block")).toBe(false);
    seedText(editor, "/to");
    await waitFor(() => expect(optionLabels()).toEqual(["TODO"]));
  });
});
