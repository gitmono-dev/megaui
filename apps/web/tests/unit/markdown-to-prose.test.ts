import { describe, expect, it } from "vitest";
import { markdownToProseBlocks } from "@/lib/adapter/markdown-to-prose";

describe("code preview Markdown", () => {
  it("advances past a hash-prefixed line that is not a heading", () => {
    expect(markdownToProseBlocks("#not a heading\nnext line")).toEqual([
      { type: "paragraph", text: "#not a heading" },
      { type: "paragraph", text: "next line" },
    ]);
  });
});
