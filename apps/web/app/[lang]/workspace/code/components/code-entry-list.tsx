import Link from "next/link";
import { File as FileGlyph, Folder } from "lucide-react";
import type { TreeNode } from "@megaui/core";
import { MEGA_SPACING_TOKENS, MEGA_TOKENS } from "@megaui/ui/tokens";

export function CodeEntryList({ entries, workspaceBase, rowType }: {
  entries: readonly Pick<TreeNode, "name" | "path" | "kind">[];
  workspaceBase: string;
  rowType: "root-row" | "dir-row";
}) {
  return <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
    {entries.map((entry) => {
      const directory = entry.kind === "directory";
      const Icon = directory ? Folder : FileGlyph;
      return <li key={entry.path} data-kind={entry.kind} data-mega-code={rowType} style={{ borderBottom: `1px solid ${MEGA_TOKENS.border}`, padding: `${MEGA_SPACING_TOKENS[6]} 0` }}>
        <Link href={`${workspaceBase}/code/${entry.path.split("/").map(encodeURIComponent).join("/")}`} style={{ alignItems: "center", color: MEGA_TOKENS.text, display: "inline-flex", fontSize: "var(--mega-density-font-size)", fontWeight: directory ? 600 : 400, gap: MEGA_SPACING_TOKENS[6], textDecoration: "none" }}>
          <Icon aria-hidden color={directory ? MEGA_TOKENS.accent : MEGA_TOKENS.muted} size={16} />
          <span>{entry.name}</span>
        </Link>
      </li>;
    })}
  </ul>;
}
