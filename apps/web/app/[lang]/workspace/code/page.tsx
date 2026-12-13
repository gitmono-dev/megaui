// megaui:apps/next-app/app/[lang]/workspace/code/page.tsx@0ff3a9d
//
// Diff vs upstream (GC-03 / WA-08):
// - No workspace toggle-star (mega2-backed; star unavailable).
// - Fail-closed: root-entries/workspace errors surface alert+retry (no fixtures).
"use client";

import { useQuery } from "@tanstack/react-query";
import { BookOpen, CircleDot, Folder, GitPullRequest, Map as MapIcon } from "lucide-react";
import Link from "next/link";
import { useMemo, type CSSProperties } from "react";

import type { RootEntry } from "@megaui/core";
import { megaGet, megaQueryKeys } from "@megaui/ui/query";

import { useSiteName } from "@/lib/site-name-context";
import { MEGA_RADIUS_TOKENS, MEGA_SPACING_TOKENS, MEGA_TOKENS } from "@megaui/ui/tokens";

import { useTranslation } from "@/hooks/use-translation";
import { MarkdownContent } from "@/components/markdown-content";
import { CodeEntryList } from "./components/code-entry-list";
import { CodeSidebar, LatestCommit, useCodeHistory } from "./components/code-overview";
import { DirectoryReadme } from "./components/directory-readme";
import { shouldForcePlainText, type SourceFilePayload } from "./[...path]/lib/code-path-source";
import styles from "./code.module.css";

const sectionStyle: CSSProperties = {
  background: MEGA_TOKENS.bg,
  borderBottom: `1px solid ${MEGA_TOKENS.border}`,
  padding: `calc(${MEGA_SPACING_TOKENS[8]} * 2.25) calc(${MEGA_SPACING_TOKENS[8]} * 3.5) calc(${MEGA_SPACING_TOKENS[8]} * 1.75)`,
};

function RepositoryIntro({ entries, workspaceBase }: { entries: RootEntry[]; workspaceBase: string }) {
  const { t } = useTranslation();
  const { overview, readme } = t.workspace.code;
  const setting = useQuery({
    queryKey: megaQueryKeys.codeReadme(),
    queryFn: () => megaGet<{ markdown: string }>("code-readme"),
    retry: false,
  });
  const markdown = setting.data?.markdown.trim() ? setting.data.markdown : "";
  const path = entries.find(entry => entry.kind === "file" && entry.name.toLowerCase() === "readme.md")?.path;
  const source = useQuery({
    queryKey: megaQueryKeys.sourceFile(path ?? ""),
    queryFn: () => megaGet<SourceFilePayload>("source-file", { path: path ?? "" }),
    enabled: !setting.isPending && !markdown && Boolean(path),
    retry: false,
  });

  if (setting.isPending || (!markdown && path && source.isPending)) return null;
  if (markdown || (path && (source.data?.content.trim() || source.isError))) {
    return (
      <section className={styles.intro} aria-label={readme.title} data-mega-code="root-readme">
        <h2><BookOpen size={16} aria-hidden />{readme.title}</h2>
        {markdown ? <div data-mega-code="readme" className={styles.markdown}><MarkdownContent text={markdown} /></div>
          : source.data && !shouldForcePlainText(source.data)
            ? <DirectoryReadme markdown={source.data.content} path="" workspaceBase={workspaceBase} />
            : <p><Link href={workspaceBase + "/code/" + path}>{path}</Link></p>}
      </section>
    );
  }

  const directories = new Set(entries.filter(entry => entry.kind === "directory").map(entry => entry.name));
  return (
    <section className={styles.intro} data-mega-code="guide">
      <h2><MapIcon size={16} aria-hidden />{overview.guide}</h2>
      <p>{overview.guideHint}</p>
      <div className={styles.directories}>
        {Object.entries(overview.directories).filter(([name]) => directories.has(name)).map(([name, purpose]) => (
          <Link href={workspaceBase + "/code/" + name} key={name}>
            <Folder size={15} aria-hidden /><strong>{name}/</strong><span>{purpose}</span>
          </Link>
        ))}
      </div>
      <div className={styles.links}>
        <Link href={workspaceBase + "/docs"}><BookOpen size={15} aria-hidden />{overview.docs}</Link>
        <Link href={workspaceBase + "/cls"}><GitPullRequest size={15} aria-hidden />{overview.changes}</Link>
        <Link href={workspaceBase + "/issues"}><CircleDot size={15} aria-hidden />{overview.issues}</Link>
      </div>
    </section>
  );
}

function sortEntries(entries: readonly RootEntry[]): RootEntry[] {
  return [...entries].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "directory" ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

export default function CodeRootPage() {
  const { locale, t } = useTranslation();
  const siteName = useSiteName();
  const workspaceBase = `/${locale}/workspace`;
  const code = t.workspace.code;

  const rootEntriesQuery = useQuery({
    queryKey: megaQueryKeys.rootEntries(),
    queryFn: () => megaGet<RootEntry[]>("root-entries"),
  });

  const history = useCodeHistory();
  const entries = useMemo(
    () => sortEntries(rootEntriesQuery.data ?? []),
    [rootEntriesQuery.data],
  );

  if (rootEntriesQuery.isPending) {
    return (
      <main aria-busy="true" data-mega-code="page">
        <div data-mega-code="skeleton" style={sectionStyle}>
          <div style={{ background: MEGA_TOKENS.subtle, borderRadius: MEGA_RADIUS_TOKENS.md, height: 44, maxWidth: 520 }} />
        </div>
        <span
          style={{
            clip: "rect(0 0 0 0)",
            clipPath: "inset(50%)",
            height: 1,
            overflow: "hidden",
            position: "absolute",
            whiteSpace: "nowrap",
            width: 1,
          }}
        >
          {code.loading}
        </span>
      </main>
    );
  }

  // Fail-closed on mega2-backed surfaces (workspace soft-fallback alone is not enough).
  if (rootEntriesQuery.isError) {
    return (
      <main data-mega-code="page">
        <div role="alert" style={{ ...sectionStyle, alignItems: "center", display: "flex", gap: MEGA_SPACING_TOKENS[8] }}>
          <p style={{ color: MEGA_TOKENS.muted, fontSize: "var(--mega-density-font-size)", margin: 0 }}>{code.error}</p>
          <code style={{ color: MEGA_TOKENS.muted, fontFamily: MEGA_TOKENS.fontMono, fontSize: "calc(var(--mega-density-font-size) - 3px)" }}>
            MEGA-CODE-LOAD
          </code>
          <button
            data-mega-code="retry"
            onClick={() => {
              for (const query of [rootEntriesQuery]) {
                if (query.isError) void query.refetch();
              }
            }}
            type="button"
          >
            {code.retry}
          </button>
        </div>
      </main>
    );
  }

  return (
    <main data-mega-code="page" className={styles.page}>
      <header data-mega-code="header" style={sectionStyle}>
        <div style={{ alignItems: "baseline", display: "flex", gap: MEGA_SPACING_TOKENS[8] }}>
          <h1 data-mega-code="workspace-name" style={{ fontSize: "1.35rem", fontWeight: 650, margin: 0 }}>
            {siteName}
          </h1>
          <span style={{ color: MEGA_TOKENS.muted, fontSize: "calc(var(--mega-density-font-size) - 1px)" }}>
            {code.header.monorepoChip}
          </span>
        </div>
      </header>

      <div className={styles.layout}>
        <div className={styles.primary}>
          <section data-mega-code="root-table" className={styles.table}>
            <LatestCommit history={history} />
            {entries.length === 0 ? (
              <p data-mega-code="empty">{code.table.empty}</p>
            ) : (
              <CodeEntryList entries={entries} workspaceBase={workspaceBase} rowType="root-row" now={rootEntriesQuery.dataUpdatedAt} />
            )}
          </section>
          <RepositoryIntro entries={entries} workspaceBase={workspaceBase} />
        </div>
        <CodeSidebar history={history} workspaceBase={workspaceBase}
          hasArtifacts={entries.some(entry => entry.kind === "directory" && entry.name === "artifact")} />
      </div>
    </main>
  );
}
