// megaui-only (WA-10): lean revisions page — cards + compare link + commits.
"use client";

import { GitCommitHorizontal } from "lucide-react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import type { CIStatus } from "@megaui/core";
import { MegaApiError, megaGet, megaQueryKeys } from "@megaui/ui/query";

import { WorkspaceLoading } from "@/app/[lang]/workspace/components/workspace-loading";
import { useTranslation } from "@/hooks/use-translation";
import { useCurrentCL } from "../cl-route";
import shared from "../cl-subpage.module.css";
import styles from "./revisions.module.css";

const ciTone = {
  passing: "success",
  failing: "danger",
  running: "accent",
  queued: "accent",
  skipped: "muted",
} satisfies Record<CIStatus, string>;

interface ClCommit {
  sha: string;
  message: string;
  authorName: string;
  authorEmail: string;
}

export default function CLRevisionsPage() {
  const cl = useCurrentCL();
  const { locale, t } = useTranslation();
  const revisionsText = t.workspace.clDetail.revisions;
  const clNumber = cl.number;
  const [fromRev, setFromRev] = useState<number | "">("");
  const [toRev, setToRev] = useState<number | "">("");

  const commitsQuery = useQuery({
    queryKey: megaQueryKeys.clCommits(clNumber),
    queryFn: () => megaGet<ClCommit[]>(["cls", String(clNumber), "commits"]),
    retry: (count, error) => !(error instanceof MegaApiError && error.status === 404) && count < 2,
  });

  const revisions = cl.revisions;
  const compareHref = fromRev !== "" && toRev !== "" && fromRev < toRev
    ? `/${locale}/workspace/cls/${cl.publicId}/files?range=${fromRev}..${toRev}`
    : null;

  return (
    <section data-mega-cls="revisions" className={shared.stack}>
      {revisions.length === 0 ? (
        <div className={shared.panel}>
          <p className={shared.empty} data-mega-cls="revisions-empty">{revisionsText.empty}</p>
        </div>
      ) : (
        <>
          <div className={`${shared.panel} ${styles.compareBar}`} data-mega-cls="compare-bar">
            <strong>{revisionsText.compareBar.compare}</strong>
            <label>
              {revisionsText.compareBar.fromAriaLabel}
              <select
                aria-label={revisionsText.compareBar.fromAriaLabel}
                data-mega-cls="compare-from"
                onChange={(event) => setFromRev(event.target.value ? Number(event.target.value) : "")}
                value={fromRev === "" ? "" : String(fromRev)}
              >
                <option value="">—</option>
                {revisions.map((rev) => (
                  <option key={rev.id} value={rev.number}>
                    {revisionsText.compareBar.revChip.replace("{rev}", String(rev.number))}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {revisionsText.compareBar.toAriaLabel}
              <select
                aria-label={revisionsText.compareBar.toAriaLabel}
                data-mega-cls="compare-to"
                onChange={(event) => setToRev(event.target.value ? Number(event.target.value) : "")}
                value={toRev === "" ? "" : String(toRev)}
              >
                <option value="">—</option>
                {revisions.map((rev) => (
                  <option key={rev.id} value={rev.number}>
                    {revisionsText.compareBar.revChip.replace("{rev}", String(rev.number))}
                  </option>
                ))}
              </select>
            </label>
            {compareHref ? (
              <Link className={shared.actionLink} data-mega-cls="view-range-diff" href={compareHref}>
                {revisionsText.compareBar.viewRangeDiff}
              </Link>
            ) : null}
          </div>

          <ul className={styles.revisionList} data-mega-cls="revision-list" aria-label={revisionsText.timelineAriaLabel}>
            {revisions.map((rev, index) => (
              <li className={shared.panel} data-mega-cls="revision-card" key={rev.id}>
                <header className={shared.panelHeader}>
                  <div className={styles.revisionHeading}>
                    <h2 className={shared.panelTitle}>
                      {revisionsText.card.title.replace("{rev}", String(rev.number))}
                    </h2>
                    {index === revisions.length - 1 ? (
                      <span className={shared.pill} data-tone="accent" data-mega-cls="revision-current">
                        {revisionsText.card.current}
                      </span>
                    ) : null}
                    {rev.forcePushed ? (
                      <span className={shared.pill} data-tone="warning">{revisionsText.card.forcePush}</span>
                    ) : null}
                  </div>
                  <span className={shared.pill} data-tone={ciTone[rev.ci]}>
                    {revisionsText.card.ci.replace("{status}", revisionsText.card.ciStatuses[rev.ci] ?? rev.ci)}
                  </span>
                </header>
                <div className={shared.panelBody}>
                  <p className={styles.summary}>{rev.summary}</p>
                  <p className={`${shared.muted} ${styles.metadata}`}>
                    {revisionsText.card.commits.replace("{count}", String(rev.commitList.length))}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      <section className={shared.panel} data-mega-cls="cl-commits">
        <header className={shared.panelHeader}>
          <h2 className={shared.panelTitle}>
            <GitCommitHorizontal size={17} aria-hidden />
            {revisionsText.clCommits.title}
            {commitsQuery.isSuccess ? <span className={shared.count}>{commitsQuery.data.length}</span> : null}
          </h2>
        </header>
        {commitsQuery.isPending ? (
          <div className={shared.panelBody}>
            <WorkspaceLoading label={revisionsText.clCommits.loading} />
          </div>
        ) : commitsQuery.isError ? (
          <div className={shared.panelBody}>
            <div className={shared.errorBar} role="alert">
              {revisionsText.clCommits.error}
              <button data-mega-cls="retry" onClick={() => void commitsQuery.refetch()} type="button">
                {revisionsText.clCommits.retry}
              </button>
            </div>
          </div>
        ) : commitsQuery.data.length === 0 ? (
          <p className={shared.empty} data-mega-cls="commits-empty">{revisionsText.clCommits.empty}</p>
        ) : (
          <ul className={styles.commitList} data-mega-cls="commits-list">
            {commitsQuery.data.map((commit) => (
              <li data-mega-cls="commit-row" key={commit.sha}>
                <code className={shared.mono} title={commit.sha}>{commit.sha.slice(0, 7)}</code>
                <span className={styles.commitMessage}>{commit.message}</span>
                <span className={`${shared.muted} ${styles.author}`}>{commit.authorName}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </section>
  );
}
