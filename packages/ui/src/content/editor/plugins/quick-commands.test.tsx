// @vitest-environment happy-dom
import * as React from "react";
import { useEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { $createParagraphNode, $createTextNode, $getRoot, $getSelection, $isElementNode, $isParagraphNode, $isRangeSelection, $isTextNode, KEY_ARROW_DOWN_COMMAND, KEY_ENTER_COMMAND, type LexicalEditor, type TextNode } from "lexical";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { $createMegaBlock, $createMegaCodeBlock, $createMegaTableBlockWithEmptyGrid, $createOutlineTable, $createRoamMacro, $findMegaBlockById, $isMegaBlockNode, $setTableCellText, createEmptyMegaDocumentEditorStateJSON, type MegaBlockNode } from "@megaui/content";
import { isBlockId } from "@megaui/core";
import { MegaContentEditor } from "../editor";
import { $createEditorRefNode } from "../nodes";
import { EditorOutlineTableNode } from "../outline-table-node";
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
});
