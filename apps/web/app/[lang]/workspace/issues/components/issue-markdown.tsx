"use client";

import { RoamContentView } from "@/components/roam-content-view";

export function IssueMarkdown({ text, bodyJson }: { text: string; bodyJson?: string }) {
  return <RoamContentView bodyJson={bodyJson} text={text} />;
}
