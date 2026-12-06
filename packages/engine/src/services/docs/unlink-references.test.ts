import { describe, expect, it } from "vitest";
import {
  extractBlockInlineTexts,
  unlinkDeletedDocReferences,
} from "./unlink-references";
import { validateDocBodyJson } from "./validation";

function makeDocBody(children: Array<Record<string, unknown>>): string {
  return JSON.stringify({
    root: {
      type: "root",
      direction: null,
      format: "",
      indent: 0,
      version: 1,
      children,
    },
  });
}

function makeBlock(blockId: string, children: Array<Record<string, unknown>>): Record<string, unknown> {
  return {
    type: "mega-block",
    blockId,
    variant: "text",
    direction: null,
    format: "",
    indent: 0,
    version: 1,
    children,
  };
}

function makeText(text: string): Record<string, unknown> {
  return {
    type: "text",
    text,
    detail: 0,
    format: 0,
    mode: "normal",
    style: "",
    version: 1,
  };
}

describe("unlinkDeletedDocReferences", () => {
  it("converts wikilinks and tags to plain text while preserving surrounding text", () => {
    const body = makeDocBody([
      makeBlock("blk_a1234567", [
        makeText("See "),
        {
          type: "mega-ref",
          version: 1,
          ref: { kind: "doc", targetId: "doc_target", targetTitle: "Old Name" },
        },
        makeText(" and "),
        {
          type: "mega-ref",
          version: 1,
          ref: {
            kind: "doc",
            notation: "tag",
            tagPrefix: "inline",
            targetId: "doc_target",
            targetTitle: "Old Name",
          },
        },
        makeText(" plus #"),
        {
          type: "mega-ref",
          version: 1,
          ref: {
            kind: "doc",
            notation: "tag",
            targetId: "doc_target",
            targetTitle: "Old Name",
          },
        },
        makeText(" done."),
      ]),
    ]);

    const result = unlinkDeletedDocReferences(body, {
      docId: "doc_target",
      docTitle: "Current Spec",
      blockTexts: new Map(),
    });

    expect(result.changed).toBe(true);
    expect(result.unlinkedCount).toBe(3);
    expect(() => validateDocBodyJson(result.bodyJson)).not.toThrow();

    const parsed = JSON.parse(result.bodyJson);
    expect(parsed.root.children[0].children).toEqual([
      makeText("See Current Spec and Current Spec plus Current Spec done."),
    ]);
  });

  it("converts block references and block/page embeds using live text from the deleted doc", () => {
    const deletedDocBody = makeDocBody([
      makeBlock("blk_src12345", [
        makeText("Important milestone note"),
        makeBlock("blk_chd12345", [makeText("Child detail should not bleed into parent inline text")]),
      ]),
    ]);
    const blockTexts = extractBlockInlineTexts(deletedDocBody);
    expect(blockTexts.get("blk_src12345")).toBe("Important milestone note");
    expect(blockTexts.get("blk_chd12345")).toBe("Child detail should not bleed into parent inline text");

    const referringBody = makeDocBody([
      makeBlock("blk_ref12345", [
        makeText("Quote: "),
        {
          type: "mega-block-ref",
          version: 1,
          blockRef: {
            targetDocId: "doc_deleted",
            targetBlockId: "blk_src12345",
            label: "Stale label",
            status: "ok",
          },
        },
      ]),
      makeBlock("blk_emb12345", [
        {
          type: "mega-embed",
          version: 1,
          text: "{{[[embed]]: ((blk_src12345))}}",
          targetDocId: "doc_deleted",
          label: "Stale embed",
        },
      ]),
      makeBlock("blk_pg123456", [
        {
          type: "mega-embed",
          version: 1,
          text: "{{[[embed]]: [[Target Doc]]}}",
          targetDocId: "doc_deleted",
          label: "Target Doc",
        },
      ]),
    ]);

    const result = unlinkDeletedDocReferences(referringBody, {
      docId: "doc_deleted",
      docTitle: "Target Doc",
      blockTexts,
    });

    expect(result.changed).toBe(true);
    expect(result.unlinkedCount).toBe(3);
    expect(() => validateDocBodyJson(result.bodyJson)).not.toThrow();

    const parsed = JSON.parse(result.bodyJson);
    expect(parsed.root.children[0].children).toEqual([makeText("Quote: Important milestone note")]);
    expect(parsed.root.children[1].children).toEqual([makeText("Important milestone note")]);
    expect(parsed.root.children[2].children).toEqual([makeText("Target Doc")]);
  });

  it("unwraps internal doc hyperlinks while leaving unrelated refs untouched", () => {
    const body = makeDocBody([
      makeBlock("blk_lnk12345", [
        makeText("Keep "),
        {
          type: "mega-ref",
          version: 1,
          ref: { kind: "doc", targetId: "doc_other", targetTitle: "Other Doc" },
        },
        makeText(" and "),
        {
          type: "link",
          version: 1,
          url: "http://127.0.0.1:17001/en/workspace/docs/doc_deleted",
          children: [makeText("Architecture Guide")],
        },
      ]),
    ]);

    const result = unlinkDeletedDocReferences(body, {
      docId: "doc_deleted",
      docTitle: "Deleted Title",
      blockTexts: new Map(),
    });

    expect(result.changed).toBe(true);
    expect(result.unlinkedCount).toBe(1);
    expect(() => validateDocBodyJson(result.bodyJson)).not.toThrow();

    const parsed = JSON.parse(result.bodyJson);
    expect(parsed.root.children[0].children).toEqual([
      makeText("Keep "),
      {
        type: "mega-ref",
        version: 1,
        ref: { kind: "doc", targetId: "doc_other", targetTitle: "Other Doc" },
      },
      makeText(" and Architecture Guide"),
    ]);
  });

  it("is a no-op when a document does not reference the deleted doc", () => {
    const body = makeDocBody([
      makeBlock("blk_noop1234", [makeText("Plain paragraph")]),
    ]);
    const result = unlinkDeletedDocReferences(body, {
      docId: "doc_deleted",
      docTitle: "Deleted",
      blockTexts: new Map(),
    });
    expect(result.changed).toBe(false);
    expect(result.unlinkedCount).toBe(0);
    expect(result.bodyJson).toBe(body);
  });
});
