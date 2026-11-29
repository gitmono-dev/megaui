// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { MarkdownContent } from "@/components/markdown-content";
import { markdownFromCommentBody } from "@/lib/comment-plain-text";
import { ReadmeProse } from "@/app/[lang]/workspace/code/components/readme-prose";

afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = ""; });

it("preserves comment lines and renders their fenced code with the shared highlighter", async () => {
  const lines = ["**Example**", "", "```javascript", "  const answer = 42;", "```"];
  const stored = JSON.stringify({ root: { children: lines.map(text => ({ type: "mega-block", children: text ? [{ type: "text", text }] : [] })) } });
  expect(markdownFromCommentBody(stored)).toBe(lines.join("\n"));
  expect(markdownFromCommentBody("plain text")).toBe("plain text");
  expect(markdownFromCommentBody(JSON.stringify({ root: { children: [{ type: "mega-code-block", language: "ts", children: [{ type: "text", text: "const fence = ```" }] }] } })))
    .toBe("````ts\nconst fence = ```\n````");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div"); document.body.append(container);
  const root = createRoot(container);
  await act(async () => { root.render(<MarkdownContent text={markdownFromCommentBody(stored)} />); });
  expect(container.querySelector("strong")?.textContent).toBe("Example");
  await vi.waitFor(() => {
    const shadow = container.querySelector('[data-mega-code-block="javascript"] diffs-container')?.shadowRoot;
    expect(shadow?.textContent).toContain("answer");
    expect(shadow?.querySelectorAll("[data-line] span[style]").length).toBeGreaterThan(1);
  }, { timeout: 5000 });
  await act(async () => root.unmount());
});

it("renders legacy code preview blocks using the same Markdown and code view", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div"); document.body.append(container);
  const root = createRoot(container);
  await act(async () => { root.render(<ReadmeProse blocks={[
    { type: "heading", level: 2, text: "**Guide**" },
    { type: "code", language: "javascript", text: "const fence = '```';" },
  ]} />); });
  expect(container.querySelector("h2 strong")?.textContent).toBe("Guide");
  await vi.waitFor(() => {
    const shadow = container.querySelector('[data-mega-code-block="javascript"] diffs-container')?.shadowRoot;
    expect(shadow?.textContent).toContain("const fence");
  }, { timeout: 5000 });
  await act(async () => root.unmount());
});
