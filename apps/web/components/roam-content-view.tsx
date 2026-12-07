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

/**
 * Renders rich Roam Lexical JSON with identical Doc typography (`14px / 22px`) when present,
 * falling back cleanly to MarkdownContent (also styled identically to Doc).
 */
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
