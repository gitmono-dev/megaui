import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { DirectoryReadme } from "@/app/[lang]/workspace/code/components/directory-readme";
import { markdownToProseBlocks } from "@/lib/adapter/markdown-to-prose";

describe("directory README", () => {
  it("renders Markdown and resolves relative repository links without rendering raw HTML", () => {
    const html = renderToStaticMarkup(<DirectoryReadme workspaceBase="/zh-CN/workspace" path="project/libra" markdown={'# Libra\n\n[Guide](docs/guide.md#intro)\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n<script>alert(1)</script>'} />);
    expect(html).toContain("<h1>Libra</h1>");
    expect(html).toContain('href="/zh-CN/workspace/code/project/libra/docs/guide.md#intro"');
    expect(html).toContain("<table>");
    expect(html).not.toContain("<script>");
  });

  it("continues when a source line starts with a non-heading hash", () => {
    expect(markdownToProseBlocks("#not a heading\ntext")).toEqual([
      { type: "paragraph", text: "#not a heading" },
      { type: "paragraph", text: "text" },
    ]);
  });

  it("routes a repository image through the authenticated image endpoint", () => {
    const html = renderToStaticMarkup(<DirectoryReadme workspaceBase="/en/workspace" path="project/libra" markdown="![Banner](docs/image/libra-banner.png)" />);
    expect(html).toContain('src="/api/mega/code-image?path=project%2Flibra%2Fdocs%2Fimage%2Flibra-banner.png"');
  });

  it("routes SVG references through the image endpoint", () => {
    const html = renderToStaticMarkup(<DirectoryReadme workspaceBase="/en/workspace" path="project/libra" markdown="![Logo](docs/logo.svg)" />);
    expect(html).toContain('src="/api/mega/code-image?path=project%2Flibra%2Fdocs%2Flogo.svg"');
  });

  it("renders Markdown formatting and resolves links from the repository root", () => {
    const html = renderToStaticMarkup(<DirectoryReadme workspaceBase="/en/workspace" path="" markdown={'# `libra add`\n\n**Important**\n\n```sh\nlibra add .\n```\n\n[Guide](docs/guide.md)'} />);
    expect(html).toContain("<h1><code>libra add</code></h1>");
    expect(html).toContain("<strong>Important</strong>");
    expect(html).toContain('data-mega-code-block="sh"');
    expect(html).toContain('href="/en/workspace/code/docs/guide.md"');
  });
});
