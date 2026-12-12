// @vitest-environment happy-dom
import * as React from "react";
import { useEffect } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { $createTextNode, $getRoot, type LexicalEditor } from "lexical";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { $createMegaBlock, $isMegaBlockNode, $isRoamMacroNode, createEmptyMegaDocumentEditorStateJSON } from "@megaui/content";
import { MegaContentEditor } from "../editor";
import { TodoCheckboxPlugin } from "./todo-checkbox";

afterEach(cleanup);

const LABELS = { markComplete: "Mark TODO complete", markIncomplete: "Mark TODO incomplete" };

function EditorCapture({ onReady }: { readonly onReady: (editor: LexicalEditor) => void }): null {
  const [editor] = useLexicalComposerContext();
  useEffect(() => onReady(editor), [editor, onReady]);
  return null;
}

function renderTodoOutline() {
  let editor!: LexicalEditor;
  const { container } = render(
    <div data-mega-content="outliner">
      <MegaContentEditor initialStateJSON={createEmptyMegaDocumentEditorStateJSON()} placeholder="Write" preset="document">
        <TodoCheckboxPlugin labels={LABELS} />
        <EditorCapture onReady={(ready) => { editor = ready; }} />
      </MegaContentEditor>
    </div>,
  );
  act(() => editor.update(() => {
    const block = $getRoot().getFirstChild();
    if (!$isMegaBlockNode(block)) throw new Error("Expected the document seed block");
    block.setVariant("todo");
  }, { discrete: true }));
  return { editor, outliner: container.querySelector<HTMLElement>('[data-mega-content="outliner"]')! };
}

describe("TodoCheckboxPlugin", () => {
  it("positions the checkbox after the standard bullet", async () => {
    renderTodoOutline();
    const checkbox = await screen.findByRole("button", { name: LABELS.markComplete });
    expect(checkbox.style.left).toBe("20px");
    expect(checkbox.style.top).toBe("7px");
  });

  it("repositions the checkbox when the outliner switches to compact spacing", async () => {
    const { outliner } = renderTodoOutline();
    const checkbox = await screen.findByRole("button", { name: LABELS.markComplete });
    outliner.setAttribute("data-mega-content-compact", "true");
    await waitFor(() => {
      expect(checkbox.style.left).toBe("16px");
      expect(checkbox.style.top).toBe("5.5px");
    });
    outliner.setAttribute("data-mega-content-compact", "false");
    await waitFor(() => {
      expect(checkbox.style.left).toBe("20px");
      expect(checkbox.style.top).toBe("7px");
    });
  });

  it.each([
    { mode: "normal", left: "20px", top: "7px" },
    { mode: "compact", left: "16px", top: "5.5px" },
  ])("aligns the checkbox with the number in $mode mode and restores bullet spacing when cleared", async ({ mode, left, top }) => {
    const { editor, outliner } = renderTodoOutline();
    if (mode === "compact") outliner.setAttribute("data-mega-content-compact", "true");
    const setListKind = (kind: "ordered" | null) => act(() => editor.update(() => {
      const block = $getRoot().getFirstChild();
      if (!$isMegaBlockNode(block)) throw new Error("Expected the TODO block");
      block.setListKind(kind);
    }, { discrete: true }));
    const marker = () => outliner.querySelector<HTMLElement>('[data-mega-content="list-index"]');
    const checkbox = await screen.findByRole("button", { name: LABELS.markComplete });
    setListKind("ordered");
    await waitFor(() => {
      expect(marker()?.textContent).toBe("1.");
      expect(marker()?.style.left).toBe("4px");
      expect(checkbox.style.left).toBe("30px");
      expect(checkbox.style.top).toBe("7px");
    });
    setListKind(null);
    await waitFor(() => {
      expect(marker()).toBeNull();
      expect(checkbox.style.left).toBe(left);
      expect(checkbox.style.top).toBe(top);
    });
  });

  it("reflects a remote macro update even when the block itself did not change", async () => {
    let editor!: LexicalEditor;
    render(<MegaContentEditor initialStateJSON={createEmptyMegaDocumentEditorStateJSON()} placeholder="Write" preset="document">
      <TodoCheckboxPlugin labels={LABELS} />
      <EditorCapture onReady={(ready) => { editor = ready; }} />
    </MegaContentEditor>);
    act(() => editor.update(() => {
      const block = $getRoot().getFirstChild();
      if ($isMegaBlockNode(block)) block.setVariant('todo');
    }, { discrete: true }));
    await screen.findByRole('button', { name: LABELS.markComplete });
    act(() => editor.update(() => {
      const block = $getRoot().getFirstChild();
      const macro = $isMegaBlockNode(block) ? block.getFirstChild() : null;
      if (!$isRoamMacroNode(macro)) throw new Error('expected TODO macro');
      macro.setMacro('{{[[DONE]]}}');
    }, { discrete: true, skipTransforms: true, tag: 'collaboration' }));
    await waitFor(() => expect(screen.getByRole('button', { name: LABELS.markIncomplete })).toHaveAttribute('aria-pressed', 'true'));
  });
  it("renders an accessible checkbox and persists a click to the todo block", async () => {
    let editor: LexicalEditor | undefined;
    render(
      <MegaContentEditor initialStateJSON={createEmptyMegaDocumentEditorStateJSON()} placeholder="Write" preset="document">
        <TodoCheckboxPlugin labels={LABELS} />
        <EditorCapture onReady={(readyEditor) => { editor = readyEditor; }} />
      </MegaContentEditor>,
    );

    act(() => {
      editor?.update(() => {
        const block = $getRoot().getFirstChild();
        if (!$isMegaBlockNode(block)) throw new Error("Expected the document seed block");
        block.setVariant("todo");
        block.append($createTextNode("Ship the checkbox"));
      }, { discrete: true });
    });

    const checkbox = await screen.findByRole("button", { name: LABELS.markComplete });
    expect(checkbox).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(checkbox);

    await waitFor(() => expect(screen.getByRole("button", { name: LABELS.markIncomplete })).toHaveAttribute("aria-pressed", "true"));
    let todoChecked: boolean | null = null;
    editor?.getEditorState().read(() => {
      const block = $getRoot().getFirstChild();
      if (!$isMegaBlockNode(block)) throw new Error("Expected a TODO block");
      todoChecked = block.getTodoChecked();
    });
    expect(todoChecked).toBe(true);
  });

  it("does not overlay a TODO checkbox inside a collapsed parent block", async () => {
    let editor: LexicalEditor | undefined;
    render(
      <MegaContentEditor initialStateJSON={createEmptyMegaDocumentEditorStateJSON()} placeholder="Write" preset="document">
        <TodoCheckboxPlugin labels={LABELS} />
        <EditorCapture onReady={(readyEditor) => { editor = readyEditor; }} />
      </MegaContentEditor>,
    );

    act(() => {
      editor?.update(() => {
        const parent = $getRoot().getFirstChild();
        if (!$isMegaBlockNode(parent)) throw new Error("Expected the document seed block");
        parent.setCollapsed(true);
        parent.append($createMegaBlock("todo", "hidden-todo"));
      }, { discrete: true });
    });

    await waitFor(() => expect(screen.queryByRole("button", { name: LABELS.markComplete })).not.toBeInTheDocument());
  });
});
