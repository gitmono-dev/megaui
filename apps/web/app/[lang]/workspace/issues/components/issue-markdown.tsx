"use client";

import { MarkdownContent } from "@/components/markdown-content";

export function IssueMarkdown({ text }: { text: string }) {
  return <MarkdownContent text={text} />;
}
