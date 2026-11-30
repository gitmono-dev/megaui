// @vitest-environment happy-dom
import * as React from "react";
import { useEffect } from "react";
import { act, cleanup, render, waitFor, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it } from "vitest";
import { $createTextNode, $getRoot, $isTextNode, PASTE_COMMAND, type LexicalEditor } from "lexical";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { $createMegaBlock, $createMegaCodeBlock, $isMegaBlockNode, $isMegaCodeBlockNode, createEmptyMegaDocumentEditorStateJSON } from "@megaui/content";
import { MegaContentReader } from "../reader/reader";
import { MegaContentEditor } from "./editor";

afterEach(cleanup);

function Capture({ onReady }: { onReady: (editor: LexicalEditor) => void }) {
  const [editor] = useLexicalComposerContext();
  useEffect(() => onReady(editor), [editor, onReady]);
  return null;
}

describe("document links", () => {
  it("recognizes an external URL and preserves it in the read-only view", async () => {
    let editor!: LexicalEditor;
    const view = render(
      <MegaContentEditor initialStateJSON={createEmptyMegaDocumentEditorStateJSON()} placeholder="Write" preset="document">
        <Capture onReady={(value) => { editor = value; }} />
      </MegaContentEditor>,
    );
    act(() => editor.update(() => {
      const block = $getRoot().getFirstChild();
      if (!$isMegaBlockNode(block)) throw new Error("Expected a block");
      block.append($createTextNode("https://example.com/article"));
    }, { discrete: true }));
    await waitFor(() => expect(view.container.querySelector("a[href='https://example.com/article']")).toBeInTheDocument());
    const json = JSON.stringify(editor.getEditorState().toJSON());
    const reader = render(<MegaContentReader stateJSON={json} />);
    expect(within(reader.container).getByRole("link", { name: "https://example.com/article" })).toHaveAttribute("href", "https://example.com/article");
  });

  it("RN-26-09 replaces selected code with plain URL text and blocks rich-only payloads", async () => {
    const makePaste = (data: { plain?: string; html?: string; lexical?: string }) => {
      const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true });
      Object.defineProperty(event, "clipboardData", {
        value: {
          files: [],
          getData: (type: string) => {
            if (type === "text/plain" || type === "text") return data.plain ?? "";
            if (type === "text/html") return data.html ?? "";
            if (type === "application/x-lexical-editor") return data.lexical ?? "";
            return "";
          },
        },
      });
      return event;
    };
    const lexicalOnly = JSON.stringify({
      namespace: "mega-content-editor-document",
      nodes: [{
        blockId: "pastedblk001",
        children: [{ detail: 0, format: 1, mode: "normal", style: "", text: "RICH", type: "text", version: 1 }],
        collapsed: false,
        direction: null,
        format: "",
        indent: 0,
        todoChecked: false,
        type: "mega-block",
        variant: "text",
        version: 1,
      }],
    });
    const mountSelected = (kind: "code-block" | "inline-code"): LexicalEditor => {
      let editor!: LexicalEditor;
      render(
        <MegaContentEditor initialStateJSON={createEmptyMegaDocumentEditorStateJSON()} placeholder="Write" preset="document">
          <Capture onReady={(value) => { editor = value; }} />
        </MegaContentEditor>,
      );
      act(() => editor.update(() => {
        const text = $createTextNode("abc");
        if (kind === "inline-code") {
          text.toggleFormat("code");
          const block = $createMegaBlock("text", "inlineblk001").append(text);
          $getRoot().clear().append(block);
        } else {
          const code = $createMegaCodeBlock("codeblock001").append(text);
          $getRoot().clear().append(code);
        }
        text.select(1, 2);
      }, { discrete: true }));
      return editor;
    };

    for (const kind of ["code-block", "inline-code"] as const) {
      const editor = mountSelected(kind);
      const event = makePaste({
        plain: "https://example.com/docs",
        html: '<a href="https://example.com/docs">https://example.com/docs</a>',
      });
      await act(async () => {
        editor.dispatchCommand(PASTE_COMMAND, event);
        await Promise.resolve();
      });
      const json = JSON.stringify(editor.getEditorState().toJSON());
      expect(json).not.toContain('"type":"link"');
      expect(json).not.toContain('"type":"autolink"');
      editor.getEditorState().read(() => {
        const container = $getRoot().getFirstChild();
        expect(container?.getTextContent()).toBe("ahttps://example.com/docsc");
        if (kind === "inline-code" && $isMegaBlockNode(container)) {
          const texts = container.getChildren().filter($isTextNode);
          expect(texts.every((node) => node.hasFormat("code"))).toBe(true);
        }
        if (kind === "code-block") expect($isMegaCodeBlockNode(container)).toBe(true);
      });
      cleanup();
    }

    for (const kind of ["code-block", "inline-code"] as const) {
      for (const payload of [{ html: '<a href="https://example.com">link</a>' }, { lexical: lexicalOnly }]) {
        const editor = mountSelected(kind);
        const before = editor.getEditorState().toJSON();
        const event = makePaste(payload);
        let handled = false;
        await act(async () => {
          handled = editor.dispatchCommand(PASTE_COMMAND, event);
          await Promise.resolve();
        });
        expect(handled).toBe(true);
        expect(event.defaultPrevented).toBe(true);
        expect(editor.getEditorState().toJSON()).toEqual(before);
        cleanup();
      }
    }
  });

  it("RN-26-10 prevents autolinks from crossing into or absorbing inline code text", () => {
    for (const [firstCode, secondCode] of [[false, true], [true, false]] as const) {
      let editor!: LexicalEditor;
      render(
        <MegaContentEditor initialStateJSON={createEmptyMegaDocumentEditorStateJSON()} placeholder="Write" preset="document">
          <Capture onReady={(value) => { editor = value; }} />
        </MegaContentEditor>,
      );
      act(() => editor.update(() => {
        const block = $createMegaBlock("text", "crossblk0001");
        const first = $createTextNode("https://");
        const second = $createTextNode("example.com");
        if (firstCode) first.toggleFormat("code");
        if (secondCode) second.toggleFormat("code");
        block.append(first, second);
        $getRoot().clear().append(block);
      }, { discrete: true }));
      const root = editor.getEditorState().toJSON().root as unknown as {
        children: Array<{ children: Array<{ type: string; text?: string; format?: number }> }>;
      };
      expect(root.children[0]?.children).toEqual([
        expect.objectContaining({ type: "text", text: "https://", format: firstCode ? 16 : 0 }),
        expect.objectContaining({ type: "text", text: "example.com", format: secondCode ? 16 : 0 }),
      ]);
      cleanup();
    }

    let editor!: LexicalEditor;
    render(
      <MegaContentEditor initialStateJSON={createEmptyMegaDocumentEditorStateJSON()} placeholder="Write" preset="document">
        <Capture onReady={(value) => { editor = value; }} />
      </MegaContentEditor>,
    );
    act(() => editor.update(() => {
      const block = $createMegaBlock("text", "extendblk001").append($createTextNode("https://example.co"));
      $getRoot().clear().append(block);
    }, { discrete: true }));
    act(() => editor.update(() => {
      const block = $getRoot().getFirstChild();
      if (!$isMegaBlockNode(block)) throw new Error("expected block");
      const suffix = $createTextNode(".uk");
      suffix.toggleFormat("code");
      block.append(suffix);
    }, { discrete: true }));
    const root = editor.getEditorState().toJSON().root as unknown as {
      children: Array<{ children: Array<{ type: string; url?: string; text?: string; format?: number }> }>;
    };
    expect(root.children[0]?.children).toEqual([
      expect.objectContaining({ type: "autolink", url: "https://example.co" }),
      expect.objectContaining({ type: "text", text: ".uk", format: 16 }),
    ]);
  });

  it("RN-26-11 keeps ordinary URL, email, trailing code, selection link paste, and cross-bold autolinks", async () => {
    const mount = () => {
      let editor!: LexicalEditor;
      render(
        <MegaContentEditor initialStateJSON={createEmptyMegaDocumentEditorStateJSON()} placeholder="Write" preset="document">
          <Capture onReady={(value) => { editor = value; }} />
        </MegaContentEditor>,
      );
      return editor;
    };

    const urlEditor = mount();
    act(() => urlEditor.update(() => {
      $getRoot().clear().append($createMegaBlock("text", "urlblk000001").append($createTextNode("https://example.com")));
    }, { discrete: true }));
    expect((urlEditor.getEditorState().toJSON().root.children[0] as unknown as { children: Array<{ type: string; url?: string }> }).children[0])
      .toMatchObject({ type: "autolink", url: "https://example.com" });
    cleanup();

    const emailEditor = mount();
    act(() => emailEditor.update(() => {
      $getRoot().clear().append($createMegaBlock("text", "mailblk00001").append($createTextNode("user@example.com")));
    }, { discrete: true }));
    expect((emailEditor.getEditorState().toJSON().root.children[0] as unknown as { children: Array<{ type: string; url?: string }> }).children[0])
      .toMatchObject({ type: "autolink", url: "mailto:user@example.com" });
    cleanup();

    const trailingCodeEditor = mount();
    act(() => trailingCodeEditor.update(() => {
      const code = $createTextNode(" x");
      code.toggleFormat("code");
      $getRoot().clear().append($createMegaBlock("text", "trailblk0001").append($createTextNode("https://example.com"), code));
    }, { discrete: true }));
    expect((trailingCodeEditor.getEditorState().toJSON().root.children[0] as unknown as { children: Array<Record<string, unknown>> }).children)
      .toEqual([
        expect.objectContaining({ type: "autolink", url: "https://example.com" }),
        expect.objectContaining({ type: "text", text: " x", format: 16 }),
      ]);
    cleanup();

    const pasteLinkEditor = mount();
    act(() => pasteLinkEditor.update(() => {
      const text = $createTextNode("abc");
      $getRoot().clear().append($createMegaBlock("text", "selblk000001").append(text));
      text.select(1, 2);
    }, { discrete: true }));
    const pasteEvent = new ClipboardEvent("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(pasteEvent, "clipboardData", {
      value: { files: [], getData: (type: string) => (type === "text/plain" || type === "text" ? "https://example.com/linked" : "") },
    });
    await act(async () => {
      pasteLinkEditor.dispatchCommand(PASTE_COMMAND, pasteEvent);
      await Promise.resolve();
    });
    const pasteChildren = (pasteLinkEditor.getEditorState().toJSON().root.children[0] as unknown as {
      children: Array<{ type: string; text?: string; url?: string; children?: Array<{ text?: string }> }>;
    }).children;
    expect(pasteChildren).toEqual([
      expect.objectContaining({ type: "text", text: "a" }),
      expect.objectContaining({ type: "link", url: "https://example.com/linked", children: [expect.objectContaining({ text: "b" })] }),
      expect.objectContaining({ type: "text", text: "c" }),
    ]);
    cleanup();

    const boldLinkEditor = mount();
    act(() => boldLinkEditor.update(() => {
      const first = $createTextNode("https://");
      const second = $createTextNode("example.com");
      second.toggleFormat("bold");
      $getRoot().clear().append($createMegaBlock("text", "boldblk00001").append(first, second));
    }, { discrete: true }));
    const boldChildren = (boldLinkEditor.getEditorState().toJSON().root.children[0] as unknown as {
      children: Array<{ type: string; url?: string; children?: Array<{ text?: string; format?: number }> }>;
    }).children;
    expect(boldChildren).toHaveLength(1);
    expect(boldChildren[0]).toMatchObject({
      type: "autolink",
      url: "https://example.com",
      children: [
        expect.objectContaining({ type: "text", text: "https://", format: 0 }),
        expect.objectContaining({ type: "text", text: "example.com", format: 1 }),
      ],
    });
  });
});
