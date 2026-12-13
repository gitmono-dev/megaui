"use client";

import dynamic from "next/dynamic";
import { isValidMegaLexicalJson } from "@megaui/ui/content/editor";
import { useTranslation } from "@/hooks/use-translation";
import { MarkdownContent } from "@/components/markdown-content";

const MegaContentReader = dynamic(
  () => import("@megaui/ui/content/reader").then((mod) => mod.MegaContentReader),
  { ssr: false },
);

export interface RoamContentViewProps {
  readonly text: string;
  readonly bodyJson?: string;
  readonly workspaceBase?: string;
}

/** Both rich text and Markdown use Doc typography by default and inherit the discussion scale in chat. */
export function RoamContentView({ text, bodyJson, workspaceBase }: RoamContentViewProps) {
  const { locale } = useTranslation();
  const base = workspaceBase ?? `/${locale}/workspace`;

  if (bodyJson && isValidMegaLexicalJson(bodyJson)) {
    return (
      <div className="mega-doc-typography" data-mega-content="outliner" data-mega-content-compact="true">
        <MegaContentReader stateJSON={bodyJson} workspaceBase={base} />
      </div>
    );
  }

  return <MarkdownContent text={text} workspaceBase={base} />;
}
