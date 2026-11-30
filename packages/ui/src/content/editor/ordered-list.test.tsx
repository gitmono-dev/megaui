// @vitest-environment happy-dom
import * as React from "react";
import { useEffect } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { $createTextNode, $getRoot, type LexicalEditor } from "lexical";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { $createMegaBlock, $isMegaBlockNode, createEmptyMegaDocumentEditorStateJSON } from "@megaui/content";
import { MegaContentEditor } from "./editor";

afterEach(cleanup);

function EditorCapture({ onReady }: { onReady: (editor: LexicalEditor) => void }): null {
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    onReady(editor);
  }, [editor, onReady]);
  return null;
}

describe("OrderedListIndexPlugin", () => {
  it("RN-05-07 recomputes sibling data-list-index when toggling listKind in place without remounting", async () => {
    let editor!: LexicalEditor;
    const { container } = render(
      <div data-mega-content="outliner">
        <MegaContentEditor initialStateJSON={createEmptyMegaDocumentEditorStateJSON()} placeholder="Write" preset="document">
          <EditorCapture onReady={(ready) => { editor = ready; }} />
        </MegaContentEditor>
      </div>,
    );

    act(() => {
      editor.update(() => {
        const blockA = $createMegaBlock("text", "orderedA0001", false, false, null);
        blockA.append($createTextNode("Alpha"));
        const blockB = $createMegaBlock("text", "orderedB0001", false, false, "ordered");
        blockB.append($createTextNode("Bravo"));
        $getRoot().clear().append(blockA, blockB);
      }, { discrete: true });
    });

    const elA = () => container.querySelector<HTMLElement>('[data-mega-block][data-block-id="orderedA0001"]');
    const elB = () => container.querySelector<HTMLElement>('[data-mega-block][data-block-id="orderedB0001"]');

    await waitFor(() => {
      expect(elA()?.getAttribute("data-list-index")).toBeNull();
      expect(elB()?.getAttribute("data-list-index")).toBe("1");
    });

    // Toggle A to ordered in place (same nodes, same order, no remount).
    act(() => {
      editor.update(() => {
        const first = $getRoot().getFirstChild();
        if (!$isMegaBlockNode(first)) throw new Error("Expected block A");
        first.setListKind("ordered");
      }, { discrete: true });
    });

    await waitFor(() => {
      expect(elA()?.getAttribute("data-list-index")).toBe("1");
      expect(elB()?.getAttribute("data-list-index")).toBe("2");
    });

    // Toggle A back to null in place.
    act(() => {
      editor.update(() => {
        const first = $getRoot().getFirstChild();
        if (!$isMegaBlockNode(first)) throw new Error("Expected block A");
        first.setListKind(null);
      }, { discrete: true });
    });

    await waitFor(() => {
      expect(elA()?.getAttribute("data-list-index")).toBeNull();
      expect(elB()?.getAttribute("data-list-index")).toBe("1");
    });
  });

  it("preserves data-list-index inside nested embedded reader surfaces during outer updates", async () => {
    let editor!: LexicalEditor;
    const { container } = render(
      <div data-mega-content="outliner">
        <MegaContentEditor initialStateJSON={createEmptyMegaDocumentEditorStateJSON()} placeholder="Write" preset="document">
          <EditorCapture onReady={(ready) => { editor = ready; }} />
        </MegaContentEditor>
      </div>,
    );

    const contentEditable = container.querySelector<HTMLElement>('[contenteditable="true"]');
    if (!contentEditable) throw new Error("Expected contentEditable root");

    // Simulate a nested embedded MegaContentReader mounted inside an editor decorator.
    const nestedReader = document.createElement("div");
    nestedReader.setAttribute("data-mega-content", "reader");
    const embeddedOrdered = document.createElement("div");
    embeddedOrdered.setAttribute("data-mega-block", "text");
    embeddedOrdered.setAttribute("data-list-kind", "ordered");
    embeddedOrdered.setAttribute("data-list-index", "1");
    nestedReader.appendChild(embeddedOrdered);
    contentEditable.appendChild(nestedReader);

    act(() => {
      editor.update(() => {
        const block = $createMegaBlock("text", "outerOrd0001", false, false, "ordered");
        block.append($createTextNode("Outer item"));
        $getRoot().clear().append(block);
      }, { discrete: true });
    });

    await waitFor(() => {
      expect(container.querySelector('[data-block-id="outerOrd0001"]')?.getAttribute("data-list-index")).toBe("1");
    });
    expect(embeddedOrdered.getAttribute("data-list-index")).toBe("1");
  });
});
