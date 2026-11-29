"use client";

import type { ProseBlock } from "@megaui/core";
import { MEGA_SPACING_TOKENS } from "@megaui/ui/tokens";
import { MarkdownContent } from "@/components/markdown-content";

/** The legacy readme endpoint returns prose blocks; render them through the shared Markdown view. */
export function ReadmeProse({ blocks }: { blocks: readonly ProseBlock[] }) {
  const markdown = blocks.map(block => {
    switch (block.type) {
      case "heading": return `${"#".repeat(block.level)} ${block.text}`;
      case "paragraph": return block.text;
      case "quote": return block.text.split("\n").map(line => `> ${line}`).join("\n");
      case "list": return block.items.map((item, index) => `${block.ordered ? `${index + 1}.` : "-"} ${item.text}${item.detail ? ` — ${item.detail}` : ""}`).join("\n");
      case "code": {
        const length = Array.from(block.text.matchAll(/`+/g)).reduce((n, match) => Math.max(n, match[0].length + 1), 3);
        const fence = "`".repeat(length);
        return `${fence}${block.language ?? ""}\n${block.text}\n${fence}`;
      }
      case "divider": return "---";
      default: return "";
    }
  }).join("\n\n");
  return <article data-mega-code="readme" style={{ padding: MEGA_SPACING_TOKENS[8] }}><MarkdownContent text={markdown} /></article>;
}
