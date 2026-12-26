import { describe, expect, it } from "vitest";
import { extractBlockSubtreeJSON } from "@megaui/core";
import {
  markdownPage,
  fromEdn,
  toEdn,
  asMarkdown,
} from "@/app/[lang]/workspace/docs/components/doc-formats";
import { schedule } from "@/app/[lang]/workspace/docs/components/doc-extensions";

describe("document formats", () => {
  it("keeps outline, task state, code and divider in Markdown", () => {
    const input =
      "# Goals\n- [x] **Read**\n  - Details\n---\n\x60\x60\x60ts\nlet x = 1\n\x60\x60\x60";
    const doc = markdownPage("Study", input);
    expect(asMarkdown(doc)).toBe(input);
    expect(JSON.parse(doc.body).root.children[1].todoChecked).toBe(true);
    expect(() => markdownPage("Invalid", "\x60\x60\x60ts")).toThrow();
  });
  it("supports nested EDN pages with escaped strings and rejects executable forms", () => {
    const page = markdownPage("学习", '- Visit "home"\n  - Tomorrow');
    const imported = fromEdn(toEdn([page]))[0]!;
    expect(imported.title).toBe(page.title);
    expect(asMarkdown(imported)).toBe(asMarkdown(page));
    expect(() => fromEdn("#foo [1]")).toThrow();
    expect(() => fromEdn('[{:node/title "Page"}')).toThrow();
  });
  it("resolves exported block references to the imported block", () => {
    const page = markdownPage("Reference", "- Target\n- Ref");
    const tree = JSON.parse(page.body);
    tree.root.children[1].children = [{
      type: "mega-block-ref", version: 1,
      blockRef: {targetDocId: page.id, targetBlockId: tree.root.children[0].blockId},
    }];
    const roundTrip = fromEdn(toEdn([{ ...page, body: JSON.stringify(tree) }]))[0]!;
    const [target, ref] = JSON.parse(roundTrip.body).root.children;
    expect(ref.children[0].blockRef).toMatchObject({
      targetDocId: roundTrip.id, targetBlockId: target.blockId,
    });
  });
  it("keeps the original ordered item number when embedding a subtree", () => {
    const page = markdownPage("Ordered", "1. One\n2. Two\n3. Three");
    expect(asMarkdown(page)).toBe("1. One\n2. Two\n3. Three");
    const last = JSON.parse(page.body).root.children[2];
    const result = JSON.parse(extractBlockSubtreeJSON(page.body, last.blockId)!);
    expect(result.orderedStart).toBe(3);
    expect(result.root.children).toEqual([last]);
  });
  it("spaces correct answers and requeues missed answers in ten minutes", () => {
    const now = new Date("2027-01-01T00:00:00Z");
    expect(schedule(2, true, now).interval).toEqual(4);
    expect(schedule(64, false, now)).toEqual({ interval: 0, due: "2027-01-01T00:10:00.000Z" });
  });
});
