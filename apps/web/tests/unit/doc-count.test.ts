import { describe, expect, it } from "vitest";
import { getTranslation } from "@megaui/i18n";
import { docCountLabel } from "@/app/[lang]/workspace/docs/components/doc-count";

describe("document counts", () => {
  it("uses singular English only for one, independently for every statistic", () => {
    const { docs, docDetail, docEdit } = getTranslation("en").workspace;
    const { stats } = docs.header;
    for (const [label, noun] of [
      [stats.docs, "doc"], [stats.folders, "folder"], [stats.authors, "author"],
      [docDetail.toc.versions, "version"], [docDetail.article.viewsAriaLabel, "view"],
      [docDetail.article.commentsAriaLabel, "comment"], [docs.card.commentsAriaLabel, "comment"],
      [docEdit.sidePanel.referenceCount, "reference"],
    ] as const) {
      expect([0, 1, 2].map((n) => docCountLabel(label, n))).toEqual([`0 ${noun}s`, `1 ${noun}`, `2 ${noun}s`]);
    }
  });

  it("keeps Chinese counter words", () => {
    const { docs, docEdit } = getTranslation("zh-CN").workspace;
    expect(docCountLabel(docs.header.stats.docs, 1)).toBe("1 份");
    expect(docCountLabel(docEdit.sidePanel.referenceCount, 2)).toBe("2 次引用");
  });
});
