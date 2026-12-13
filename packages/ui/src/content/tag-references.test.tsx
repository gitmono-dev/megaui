// @vitest-environment happy-dom
import * as React from "react";
import { useEffect } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { $createParagraphNode, $createTextNode, $getRoot, type Klass, type LexicalEditor } from "lexical";
import { LexicalComposer } from "@lexical/react/LexicalComposer";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { ContentEditable } from "@lexical/react/LexicalContentEditable";
import { LexicalErrorBoundary } from "@lexical/react/LexicalErrorBoundary";
import { RichTextPlugin } from "@lexical/react/LexicalRichTextPlugin";
import { $createMegaCodeBlock, MegaCodeBlockNode, type RefNode, type RefNodeValue } from "@megaui/content";
import { EditorRefNode } from "./editor/nodes";
import { ReaderRefNode } from "./reader/nodes";
import { MegaContentReader } from "./reader/reader";
import { DocReferenceTitles, ReferenceChip } from "./ref-chip";
import { TagReferencesPlugin } from "./tag-references";

afterEach(cleanup);

function Capture({ ready }: { ready: (editor: LexicalEditor) => void }) {
  const [editor] = useLexicalComposerContext();
  useEffect(() => ready(editor), [editor, ready]);
  return null;
}

function Harness({ nodeClass, ready }: { nodeClass: Klass<RefNode>; ready: (editor: LexicalEditor) => void }) {
  return <LexicalComposer initialConfig={{ namespace: "tag-normalization", nodes: [nodeClass, MegaCodeBlockNode], onError: (error) => { throw error; } }}>
    <RichTextPlugin contentEditable={<ContentEditable />} placeholder={null} ErrorBoundary={LexicalErrorBoundary} />
    <TagReferencesPlugin nodeClass={nodeClass} />
    <Capture ready={ready} />
  </LexicalComposer>;
}

describe("tag references compatibility", () => {
  it.each([EditorRefNode, ReaderRefNode])("refreshes only readable page titles without rewriting %s", async (NodeClass) => {
    let editor!: LexicalEditor;
    const tree = (titles?: Map<string, string>) => (
      <DocReferenceTitles.Provider value={titles}>
        <Harness nodeClass={NodeClass} ready={(value) => { editor = value; }} />
      </DocReferenceTitles.Provider>
    );
    const { container, rerender } = render(tree());
    await act(async () => {
      editor.update(() => {
        $getRoot().clear().append($createParagraphNode().append(
          new NodeClass({ kind: "doc", targetId: "a", targetTitle: "Old" }),
          new NodeClass({ kind: "doc", targetId: "b", targetTitle: "Fallback" }),
          new NodeClass({ kind: "issue", targetId: "a", targetTitle: "Issue" }),
          $createTextNode("[[Old]]").toggleFormat("code"),
        ));
      }, { discrete: true });
    });
    const saved = JSON.stringify(editor.getEditorState().toJSON());
    rerender(tree(new Map([["a", "New"]])));
    await waitFor(() => expect(container.textContent).toBe("[[New]][[Fallback]][[Issue]][[Old]]"));
    expect(JSON.stringify(editor.getEditorState().toJSON())).toBe(saved);
    rerender(tree(Object.assign(new Map([["a", "New"]]), { complete: true })));
    expect(container.textContent).toBe("[[New]][[…]][[Issue]][[Old]]");
    expect(container.innerHTML).not.toContain("Fallback");
    expect(JSON.stringify(editor.getEditorState().toJSON())).toBe(saved);
    rerender(tree());
    expect(container.textContent).toBe("[[Old]][[Fallback]][[Issue]][[Old]]");
  });

  it.each([EditorRefNode, ReaderRefNode])("normalizes legacy tags from skipped transforms with %s and stays stable on reload", async (NodeClass) => {
    let editor!: LexicalEditor;
    const { container } = render(<Harness nodeClass={NodeClass} ready={(value) => { editor = value; }} />);
    const tag: RefNodeValue = { kind: "doc", notation: "tag", targetId: "doc-tag", targetTitle: "Planning" };
    await act(async () => {
      editor.update(() => {
        const paragraph = $createParagraphNode().append(
          $createTextNode("before ##").setFormat("bold"), new NodeClass(tag),
          $createTextNode(" #"), new NodeClass({ ...tag, tagPrefix: "inline" }),
          $createTextNode(" after"),
        );
        $getRoot().clear().append(paragraph);
      }, { discrete: true, skipTransforms: true });
    });
    await waitFor(() => expect(container.querySelectorAll('[data-ref-notation="tag"]')[0]?.textContent).toBe("#Planning"));
    editor.getEditorState().read(() => {
      const paragraph = $getRoot().getFirstChildOrThrow();
      expect(paragraph.getTextContent()).toBe("before ##Planning ##Planning after");
    });

    const saved = JSON.stringify(editor.getEditorState().toJSON());
    await act(async () => { editor.setEditorState(editor.parseEditorState(saved)); });
    expect(JSON.stringify(editor.getEditorState().toJSON())).toBe(saved);
    expect(container.querySelector("strong")?.textContent).toBe("before #");
    expect(Array.from(container.querySelectorAll('[data-ref-notation="tag"]'), (tag) => tag.textContent)).toEqual(["#Planning", "#Planning"]);
  });

  it("repairs a legacy tag with no hash without changing ordinary page and issue references", async () => {
    let editor!: LexicalEditor;
    const { container } = render(<Harness nodeClass={EditorRefNode} ready={(value) => { editor = value; }} />);
    await act(async () => {
      editor.update(() => {
        $getRoot().clear().append($createParagraphNode().append(
          new EditorRefNode({ kind: "doc", notation: "tag", targetTitle: "New" }),
          $createTextNode(" "), new EditorRefNode({ kind: "doc", targetTitle: "Wiki", targetId: "wiki" }),
          $createTextNode(" "), new EditorRefNode({ kind: "issue", targetTitle: "Issue", targetId: "42" }),
        ));
      }, { discrete: true });
    });
    expect(container.querySelector('[data-ref-notation="tag"]')?.textContent).toBe("#New");
    expect(Array.from(container.querySelectorAll('[data-mega-content="ref-bracket"]'), (el) => el.textContent)).toEqual(["[[", "]]", "[[", "]]"]);
    expect(container.querySelector('[data-ref-kind="doc"]:not([data-ref-notation="tag"])')?.textContent).toBe("Wiki");
    expect(container.querySelector('[data-ref-kind="issue"]')?.textContent).toBe("Issue");
    editor.getEditorState().read(() => expect($getRoot().getTextContent()).toBe("#New [[Wiki]] [[Issue]]"));
  });

  it("RN-26-15 keeps trailing # in inline code and code blocks when normalizing legacy tags", async () => {
    const legacyTag: RefNodeValue = { kind: "doc", notation: "tag", targetId: "doc-tag", targetTitle: "Planning" };
    for (const NodeClass of [EditorRefNode, ReaderRefNode]) {
      for (const prefixText of ["C#", "#"] as const) {
        for (const context of ["inline-code", "code-block"] as const) {
          let editor!: LexicalEditor;
          render(<Harness nodeClass={NodeClass} ready={(value) => { editor = value; }} />);
          await act(async () => {
            editor.update(() => {
              const previous = $createTextNode(prefixText);
              if (context === "inline-code") previous.toggleFormat("code");
              const tag = new NodeClass(legacyTag);
              const parent = context === "code-block"
                ? $createMegaCodeBlock("codeblock001").append(previous, tag)
                : $createParagraphNode().append(previous, tag);
              $getRoot().clear().append(parent);
            }, { discrete: true, skipTransforms: true });
          });

          await waitFor(() => {
            const state = editor.getEditorState().toJSON() as unknown as {
              root: { children: Array<{ children: Array<{ type: string; text?: string; format?: number; ref?: RefNodeValue }> }> };
            };
            expect(state.root.children[0]?.children[1]?.ref?.tagPrefix).toBe("inline");
          });

          const saved = JSON.stringify(editor.getEditorState().toJSON());
          const parsed = JSON.parse(saved) as {
            root: { children: Array<{ children: Array<{ type: string; text?: string; format?: number; ref?: RefNodeValue }> }> };
          };
          expect(parsed.root.children[0]?.children[0]).toMatchObject({
            type: "text",
            text: prefixText,
            format: context === "inline-code" ? 16 : 0,
          });
          expect(parsed.root.children[0]?.children[1]?.ref?.tagPrefix).toBe("inline");

          await act(async () => {
            editor.setEditorState(editor.parseEditorState(saved));
          });
          expect(JSON.stringify(editor.getEditorState().toJSON())).toBe(saved);
          cleanup();
        }
      }
    }
  });

  it("RN-26-17 still strips trailing # from ordinary text before a legacy tag", async () => {
    let editor!: LexicalEditor;
    render(<Harness nodeClass={EditorRefNode} ready={(value) => { editor = value; }} />);
    await act(async () => {
      editor.update(() => {
        $getRoot().clear().append(
          $createParagraphNode().append(
            $createTextNode("plain #"),
            new EditorRefNode({ kind: "doc", notation: "tag", targetId: "doc-tag", targetTitle: "Planning" }),
          ),
        );
      }, { discrete: true, skipTransforms: true });
    });

    await waitFor(() => {
      const state = editor.getEditorState().toJSON() as unknown as {
        root: { children: Array<{ children: Array<{ text?: string; ref?: RefNodeValue }> }> };
      };
      expect(state.root.children[0]?.children[0]?.text).toBe("plain ");
      expect(state.root.children[0]?.children[1]?.ref?.tagPrefix).toBe("inline");
    });
  });

  it.each([EditorRefNode, ReaderRefNode])("renders [[ ]] Roam brackets for doc, issue, and cl refs with %s while keeping #tag and @user unbracketed", async (NodeClass) => {
    let editor!: LexicalEditor;
    const { container } = render(<Harness nodeClass={NodeClass} ready={(value) => { editor = value; }} />);
    await act(async () => {
      editor.update(() => {
        $getRoot().clear().append($createParagraphNode().append(
          new NodeClass({ kind: "doc", notation: "wikilink", targetTitle: "Roadmap", targetId: "doc-1" }),
          $createTextNode(" "),
          new NodeClass({ kind: "issue", notation: "wikilink", targetTitle: "Fix crash", targetId: "42" }),
          $createTextNode(" "),
          new NodeClass({ kind: "cl", notation: "wikilink", targetTitle: "Add feature", targetId: "CLtx0AbCd012" }),
          $createTextNode(" "),
          new NodeClass({ kind: "doc", notation: "tag", tagPrefix: "inline", targetTitle: "Planning", targetId: "doc-tag" }),
          $createTextNode(" "),
          new NodeClass({ kind: "user", targetTitle: "Alice", targetId: "alice" }),
        ));
      }, { discrete: true });
    });

    await waitFor(() => {
      expect(container.querySelectorAll('[data-mega-content="ref-bracket"]')).toHaveLength(6);
    });
    expect(Array.from(container.querySelectorAll('[data-mega-content="ref-bracket"]'), (el) => el.textContent)).toEqual([
      "[[", "]]", "[[", "]]", "[[", "]]",
    ]);

    const docLink = container.querySelector<HTMLAnchorElement>('[data-mega-content="ref"][data-ref-kind="doc"]:not([data-ref-notation="tag"])');
    const issueLink = container.querySelector<HTMLAnchorElement>('[data-mega-content="ref"][data-ref-kind="issue"]');
    const clLink = container.querySelector<HTMLAnchorElement>('[data-mega-content="ref"][data-ref-kind="cl"]');
    const tagLink = container.querySelector<HTMLAnchorElement>('[data-mega-content="ref"][data-ref-notation="tag"]');
    const userLink = container.querySelector<HTMLAnchorElement>('[data-mega-content="ref"][data-ref-kind="user"]');

    expect(docLink?.textContent).toBe("Roadmap");
    expect(docLink?.getAttribute("href")).toMatch(/\/workspace\/docs\/doc-1$/);
    expect(issueLink?.textContent).toBe("Fix crash");
    expect(issueLink?.getAttribute("href")).toMatch(/\/workspace\/issues\/42$/);
    expect(clLink?.textContent).toBe("Add feature");
    expect(clLink?.getAttribute("href")).toMatch(/\/workspace\/cls\/CLtx0AbCd012$/);
    expect(tagLink?.textContent).toBe("#Planning");
    expect(userLink?.textContent).toBe("@Alice");
    expect(userLink?.getAttribute("href")).toMatch(/\/workspace\/dm\/alice$/);

    editor.getEditorState().read(() => {
      expect($getRoot().getTextContent()).toBe("[[Roadmap]] [[Fix crash]] [[Add feature]] #Planning @Alice");
    });
  });

  it("renders [[ ]] brackets in MegaContentReader for resolved/unresolved doc, issue, and cl refs without double brackets", () => {
    const refNode = (ref: RefNodeValue) => ({ type: "mega-ref", version: 1, ref });
    const textNode = (text: string) => ({ type: "text", version: 1, text, detail: 0, format: 0, mode: "normal", style: "" });
    const stateJSON = JSON.stringify({
      root: {
        type: "root",
        version: 1,
        direction: null,
        format: "",
        indent: 0,
        children: [
          {
            type: "mega-block",
            version: 1,
            blockId: "blk_refs_001",
            variant: "text",
            collapsed: false,
            todoChecked: false,
            direction: null,
            format: "",
            indent: 0,
            children: [
              refNode({ kind: "doc", targetTitle: "Runbook", targetId: "doc-1" }),
              textNode(" "),
              refNode({ kind: "issue", targetTitle: "Bug 42", targetId: "42" }),
              textNode(" "),
              refNode({ kind: "cl", targetTitle: "[[Already Bracketed]]", targetId: "CLtx0AbCd012" }),
              textNode(" "),
              refNode({ kind: "issue", targetTitle: "Missing issue" }),
              textNode(" "),
              refNode({ kind: "doc", notation: "tag", tagPrefix: "inline", targetTitle: "Urgent", targetId: "doc-2" }),
              textNode(" "),
              refNode({ kind: "user", targetTitle: "octocat", targetId: "octocat" }),
            ],
          },
        ],
      },
    });

    const { container } = render(
      <MegaContentReader
        createLabel='Create "{title}"'
        stateJSON={stateJSON}
        titleById={{ "42": "Live Bug 42" }}
        workspaceBase="/en/workspace"
      />,
    );

    const brackets = container.querySelectorAll('[data-mega-content="ref-bracket"]');
    expect(brackets).toHaveLength(8);
    expect(container.querySelector('[data-ref-kind="doc"]:not([data-ref-notation="tag"])')?.textContent).toBe("Runbook");
    expect(container.querySelector('[data-ref-kind="issue"][data-mega-content="ref"]')?.textContent).toBe("Live Bug 42");
    expect(container.querySelector('[data-ref-kind="cl"]')?.textContent).toBe("Already Bracketed");
    expect(container.querySelector('[data-ref-kind="issue"][data-mega-content="ref-unresolved"]')?.textContent).toBe("Missing issue");
    expect(container.querySelector('[data-ref-notation="tag"]')?.textContent).toBe("#Urgent");
    expect(container.querySelector('[data-ref-kind="user"]')?.textContent).toBe("@octocat");
    expect(container.querySelector('[data-mega-content="reader-content"]')?.textContent).toBe(
      "[[Runbook]] [[Live Bug 42]] [[Already Bracketed]] [[Missing issue]] #Urgent @octocat",
    );
  });

  it("renders ReferenceChip brackets directly for issue and cl contracts while leaving #tag and @user unbracketed", () => {
    const issueView = render(
      <ReferenceChip
        contract={{ href: "/en/workspace/issues/42", kind: "issue", megaContent: "ref", tagName: "a", text: "[[Fix crash]]" }}
      />,
    );
    expect(issueView.container.querySelectorAll('[data-mega-content="ref-bracket"]')).toHaveLength(2);
    expect(issueView.container.querySelector("a")?.textContent).toBe("Fix crash");
    expect(issueView.container.textContent).toBe("[[Fix crash]]");
    cleanup();

    const clView = render(
      <ReferenceChip
        contract={{ href: "/en/workspace/cls/CLtx0AbCd012", kind: "cl", megaContent: "ref", tagName: "a", text: "[[Add feature]]" }}
      />,
    );
    expect(clView.container.querySelectorAll('[data-mega-content="ref-bracket"]')).toHaveLength(2);
    expect(clView.container.querySelector("a")?.textContent).toBe("Add feature");
    expect(clView.container.textContent).toBe("[[Add feature]]");
    cleanup();

    const tagView = render(
      <ReferenceChip
        contract={{ href: "/en/workspace/docs/doc-1", kind: "doc", megaContent: "ref", tagName: "a", text: "#Planning" }}
        notation="tag"
      />,
    );
    expect(tagView.container.querySelectorAll('[data-mega-content="ref-bracket"]')).toHaveLength(0);
    expect(tagView.container.textContent).toBe("#Planning");
    cleanup();

    const userView = render(
      <ReferenceChip
        contract={{ href: "/en/workspace/dm/alice", kind: "user", megaContent: "ref", tagName: "a", text: "@Alice" }}
      />,
    );
    expect(userView.container.querySelectorAll('[data-mega-content="ref-bracket"]')).toHaveLength(0);
    expect(userView.container.textContent).toBe("@Alice");
  });
});
