"use client";

import { useQuery } from "@tanstack/react-query";
import { ChevronRight, FileDiff, GitPullRequest } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";

import { countDiffLines } from "@megaui/core";
import { MegaDiffsWorkerProvider, MegaPatchView } from "@megaui/ui/code-view";
import { megaGet } from "@megaui/ui/query";
import { useTranslation } from "@/hooks/use-translation";
import type { getCommitDetail } from "@/lib/adapter/code-overview";
import { Author } from "../../code/components/code-overview";
import { Breadcrumb, CommitError, CopySha, Pager, useCommitPage } from "../shared";
import styles from "../commits.module.css";

export default function CommitDetail() {
  const { locale, t } = useTranslation();
  const text = t.workspace.code.overview;
  const files = t.workspace.clDetail.files;
  const page = useCommitPage();
  const params = useParams<{ sha: string }>();
  const sha = params?.sha ?? "";
  const base = "/" + locale + "/workspace";
  const [style, setStyle] = useState<"unified" | "split">("unified");
  const query = useQuery({
    queryKey: ["mega", "code-history", sha, page],
    queryFn: () => megaGet<Awaited<ReturnType<typeof getCommitDetail>>>(["code-history", sha], { page: String(page) }),
    enabled: Boolean(sha),
    retry: false,
    staleTime: 60_000,
  });
  const commit = query.data;
  if (!commit) return (
    <main className={styles.page}>
      <Breadcrumb sha={sha} />
      {query.isPending ? <p aria-busy="true">{files.loading}</p> : <CommitError retry={() => void query.refetch()} />}
    </main>
  );

  const pagination = <Pager page={page} pages={Math.ceil(commit.total / commit.limit)} />;
  return (
    <main className={styles.page} data-mega-code="commit-detail">
      <Breadcrumb sha={sha} />
      <h1>{commit.message || text.commit}</h1>
      <section className={styles.info}>
        <div className={styles.bar}>
          {commit.author ? <><span>{text.submitted}</span><Author name={commit.author} /></> : text.system}
          {commit.date && <time dateTime={commit.date}>{new Date(commit.date).toLocaleString(locale)}</time>}
          {commit.changeList && <Link href={base + "/cls/" + commit.changeList.publicId}>
            <GitPullRequest size={15} aria-hidden />!{commit.changeList.number}
          </Link>}
        </div>
        <div className={styles.meta}>
          <code>{commit.sha}</code>
          <CopySha sha={commit.sha} />
          {commit.parents.length ? <>{text.parent}{commit.parents.map(parent => (
            <Link href={base + "/commits/" + parent} title={parent} key={parent} prefetch={false}>
              <code>{parent.slice(0, 7)}</code>
            </Link>
          ))}</> : text.initial}
        </div>
        {(commit.gitAuthor !== commit.author || commit.committer !== commit.gitAuthor || commit.gitMessage !== commit.message) && (
          <div className={styles.meta}>
            {commit.gitAuthor && <span>{text.gitAuthor} · {commit.gitAuthor}</span>}
            {commit.committer && <span>{text.committer} · {commit.committer}</span>}
            {commit.gitMessage !== commit.message && <span>{text.gitMessage} · {commit.gitMessage}</span>}
          </div>
        )}
      </section>
      <div className={styles.bar}>
        <strong>{commit.total === 1 ? text.oneChanged : text.changed.replace("{count}", commit.total.toLocaleString(locale))}</strong>
        <div className={styles.actions} role="group" aria-label={files.toolbar.styleAriaLabel}>
          {(["unified", "split"] as const).map(mode => (
            <button key={mode} type="button" aria-pressed={style === mode} onClick={() => setStyle(mode)}>
              {files.toolbar[mode]}
            </button>
          ))}
        </div>
        {pagination}
      </div>
      <MegaDiffsWorkerProvider>
        {commit.files.map(file => {
          const stats = countDiffLines(file.data);
          return (
            <details open key={file.path} className={styles.file} data-mega-code="commit-file">
              <summary>
                <ChevronRight size={15} aria-hidden /><FileDiff size={15} aria-hidden /><code>{file.path}</code>
                <span className={styles.add}>+{stats.additions}</span>
                <span className={styles.del}>−{stats.deletions}</span>
              </summary>
              <MegaPatchView path={file.path} patch={file.data} diffStyle={style}
                binaryLabel={files.binary} emptyLabel={t.workspace.clDetail.conversation.emptyPatch} />
            </details>
          );
        })}
      </MegaDiffsWorkerProvider>
      {commit.files.length > 0 && pagination}
    </main>
  );
}
