import { useQuery } from "@tanstack/react-query";
import { GitCommitHorizontal, History, Package, Tag, Users } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { megaGet, megaQueryKeys } from "@megaui/ui/query";
import { ShellAvatar } from "@megaui/ui/shell";
import { useTranslation } from "@/hooks/use-translation";
import type { getCommitHistory, getRecentTags } from "@/lib/adapter/code-overview";
import { CodeTime, useDirectoryChanges } from "./code-entry-list";
import styles from "../code.module.css";

export function useCodeHistory(page?: number) {
  return useQuery({
    queryKey: ["mega", "code-history", page ?? "overview"],
    queryFn: () => megaGet<Awaited<ReturnType<typeof getCommitHistory>>>("code-history", page ? { page: String(page) } : undefined),
    retry: false,
  });
}

type HistoryQuery = ReturnType<typeof useCodeHistory>;

export function Author({ name }: { name: string }) {
  const initials = name.split(/\s+/).slice(0, 2).map(part => Array.from(part)[0]).join("").toUpperCase();
  return <span className={styles.author} title={name}>
    <ShellAvatar size={22} initials={initials} /><strong>{name}</strong>
  </span>;
}

export function LatestCommit({ history }: { history: HistoryQuery }) {
  const { locale, t } = useTranslation();
  const { overview } = t.workspace.code;
  const item = history.data?.items[0];
  const count = history.data?.total ?? history.data?.items.length ?? 0;
  const countLabel = count === 1 ? overview.oneCommit : overview.commits.replace("{count}", count.toLocaleString(locale));
  const base = "/" + locale + "/workspace/commits";
  return (
    <div className={styles.history} data-mega-code="history">
      <div className={styles.commit}>
        {item ? (
          <>
            {item.author ? <Author name={item.author} /> : <strong>{overview.system}</strong>}
            <Link className={styles.message} href={base + "/" + item.sha} prefetch={false} title={item.message}>{item.message}</Link>
            <Link className={styles.sha} href={base + "/" + item.sha} prefetch={false} title={item.sha}>
              <code><GitCommitHorizontal size={15} aria-hidden />{item.sha.slice(0, 7)}</code>
            </Link>
            <CodeTime value={item.date} now={history.dataUpdatedAt} />
            <Link href={base} className={styles.historyLink}><History size={16} aria-hidden />{countLabel}</Link>
          </>
        ) : history.isPending ? t.workspace.code.loading : history.isError ? overview.unavailable : overview.noHistory}
      </div>
    </div>
  );
}

export function CodeSidebar({ history, workspaceBase, hasArtifacts }: {
  history: HistoryQuery;
  workspaceBase: string;
  hasArtifacts: boolean;
}) {
  const { t } = useTranslation();
  const { overview } = t.workspace.code;
  const tags = useQuery({
    queryKey: [...megaQueryKeys.releases(), "code-tags"],
    queryFn: () => megaGet<Awaited<ReturnType<typeof getRecentTags>>>("code-tags"),
    retry: false,
  });
  const changes = useDirectoryChanges(hasArtifacts ? "artifact" : undefined);
  const artifacts = changes.data?.filter(item => item.name !== ".gitkeep")
    .sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "")).slice(0, 3) ?? [];
  const counts = new Map<string, number>();
  for (const { author } of history.data?.items ?? []) {
    if (author) counts.set(author, (counts.get(author) ?? 0) + 1);
  }
  const authors = [...counts].sort((a, b) => b[1] - a[1]);
  const [showAll, setShowAll] = useState(false);
  function empty(query: { isError: boolean; isPending: boolean }, label: string) {
    return <p>{query.isPending ? "…" : query.isError ? overview.unavailable : label}</p>;
  }

  return (
    <aside className={styles.aside} data-mega-code="sidebar">
      <section data-mega-code="tags">
        <h2><Link href={workspaceBase + "/tags"}><Tag size={16} aria-hidden />{overview.tags}</Link></h2>
        {!tags.data?.length && empty(tags, overview.noTags)}
        {tags.data?.map(item => (
          <div key={item.name}>
            <Link href={workspaceBase + "/tags"}>{item.name}</Link>
            <CodeTime value={item.date} now={tags.dataUpdatedAt} />
          </div>
        ))}
      </section>
      <section data-mega-code="artifacts">
        <h2>{hasArtifacts
          ? <Link href={workspaceBase + "/code/artifact"}><Package size={16} aria-hidden />{overview.artifacts}</Link>
          : <><Package size={16} aria-hidden />{overview.artifacts}</>}</h2>
        {!hasArtifacts ? <p>{overview.noArtifacts}</p> : !artifacts.length && empty(changes, overview.noArtifacts)}
        {artifacts.map(item => (
          <div key={item.name}>
            <Link href={workspaceBase + "/code/artifact/" + encodeURIComponent(item.name)}>{item.name}</Link>
            <CodeTime value={item.updatedAt} now={changes.dataUpdatedAt} />
          </div>
        ))}
      </section>
      <section data-mega-code="contributors">
        <h2><Users size={16} aria-hidden />{overview.contributors}{authors.length > 0 && <span>{authors.length}</span>}</h2>
        {history.data && (history.data.total ?? 0) > history.data.items.length &&
          <p>{overview.recent.replace("{count}", String(history.data.items.length))}</p>}
        {!authors.length && empty(history, overview.noAuthors)}
        {authors.slice(0, showAll ? authors.length : 6).map(([name, count]) => (
          <div key={name}>
            <Author name={name} />
            <span>{count === 1 ? overview.oneCommit : overview.commits.replace("{count}", String(count))}</span>
          </div>
        ))}
        {authors.length > 6 && <button type="button" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>
          {showAll ? "−" : "+" + (authors.length - 6)} {overview.contributors}
        </button>}
      </section>
    </aside>
  );
}
