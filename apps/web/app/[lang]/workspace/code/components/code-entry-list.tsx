import { useQuery } from "@tanstack/react-query";
import { File as FileGlyph, Folder } from "lucide-react";
import Link from "next/link";

import type { RootEntry, TreeNode } from "@megaui/core";
import { megaGet, megaQueryKeys } from "@megaui/ui/query";
import { useTranslation } from "@/hooks/use-translation";
import type { getDirectoryChanges } from "@/lib/adapter/code-overview";
import { RelativeTime } from "../../docs/components/relative-time";
import styles from "../code.module.css";

export function CodeTime({ value, now }: { value?: string | null; now: number }) {
  const { locale } = useTranslation();
  if (!value || !(Date.parse(value) > 0)) return null;
  return (
    <span className={styles.date} title={new Date(value).toLocaleString(locale)}>
      <RelativeTime locale={locale} now={new Date(now).toISOString()} value={value} />
    </span>
  );
}

export function useDirectoryChanges(path?: string) {
  return useQuery({
    queryKey: [...megaQueryKeys.codeTree(path), "changes"],
    queryFn: () => megaGet<Awaited<ReturnType<typeof getDirectoryChanges>>>("code-changes", { path: path ?? "" }),
    enabled: Boolean(path),
    retry: false,
  });
}

type Entry = Pick<TreeNode, "name" | "path" | "kind"> & Partial<Pick<RootEntry, "lastCommitMessage" | "updatedAt">>;

export function CodeEntryList({ entries, workspaceBase, rowType, path, now }: {
  entries: readonly Entry[];
  workspaceBase: string;
  rowType: "root-row" | "dir-row";
  path?: string;
  now?: number;
}) {
  const changes = useDirectoryChanges(path);
  const byName = new Map(changes.data?.map(item => [item.name, item]));
  return (
    <ul className={styles.entries}>
      {entries.map(entry => {
        const directory = entry.kind === "directory";
        const Icon = directory ? Folder : FileGlyph;
        const { lastCommitMessage, updatedAt } = byName.get(entry.name) ?? entry;
        return (
          <li key={entry.path} data-kind={entry.kind} data-mega-code={rowType} className={styles.row}>
            <Link href={workspaceBase + "/code/" + entry.path.split("/").map(encodeURIComponent).join("/")} title={entry.name}>
              <Icon aria-hidden size={16} />
              <span>{entry.name}</span>
            </Link>
            <span className={styles.message} title={lastCommitMessage}>{lastCommitMessage}</span>
            <CodeTime value={updatedAt} now={now ?? changes.dataUpdatedAt} />
          </li>
        );
      })}
    </ul>
  );
}
