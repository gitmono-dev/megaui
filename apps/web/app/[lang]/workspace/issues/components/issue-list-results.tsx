import Link from "next/link";
import { CircleCheck, CircleDot, Folder, MessageSquare } from "lucide-react";
import type { Issue } from "@megaui/core";

import { useTranslation } from "@/hooks/use-translation";
import styles from "../../cls/cl-list.module.css";
import issueStyles from "../issue-list.module.css";

interface IssueListResultsProps {
  readonly onNextPage: () => void;
  readonly onPreviousPage: () => void;
  readonly page: number;
  readonly pageSize: number;
  readonly rows: readonly Issue[];
  readonly total: number;
  readonly totalPages: number;
  readonly workspaceBase: string;
}

export function IssueListResults({ onNextPage, onPreviousPage, page, pageSize, rows, total, totalPages, workspaceBase }: IssueListResultsProps) {
  const { locale, t } = useTranslation();
  const issuesText = t.workspace.issues;
  const dateFormat = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });

  return (
    <>
      {rows.length === 0 ? (
        <p className={styles.notice} data-mega-issues="empty">{issuesText.empty}</p>
      ) : (
        <ul className={styles.list} data-mega-issues="list">
          {rows.map((issue) => {
            const StateIcon = issue.state === "open" ? CircleDot : CircleCheck;
            const author = issue.author.displayName || issue.author.username;
            return (
              <li className={`${styles.row} ${issueStyles.row}`} data-mega-issues="row" key={issue.id}>
                <StateIcon className={styles.stateIcon} data-state={issue.state} aria-hidden="true" />
                <div className={styles.rowBody}>
                  <Link className={styles.title} href={`${workspaceBase}/issues/${issue.publicId ?? issue.number}`}>{issue.title}</Link>
                  <div className={styles.meta}>
                    <span>{issue.publicId ?? `#${issue.number}`}</span>
                    <span>{issue.state === "open" ? issuesText.openTab : issuesText.closedTab}</span>
                    <span className={styles.author} title={author}>{author}</span>
                    <time dateTime={issue.createdAt}>{t.workspace.clsList.row.openedOn.replace("{date}", dateFormat.format(new Date(issue.createdAt)))}</time>
                    {issue.packageId && <span className={styles.repo}><Folder size={13} aria-hidden="true" />{issue.packageId}</span>}
                    <span>{issue.priority}</span>
                    {issue.labels.map(label => <span key={label.id}>{label.name}</span>)}
                    {issue.assignees.length > 0 && <span>{issuesText.row.assigneesAriaLabel}: {issue.assignees.map(user => user.displayName || user.username).join(", ")}</span>}
                  </div>
                </div>
                {issue.commentCount > 0 && <span className={styles.ci} aria-label={`${issue.commentCount} ${issuesText.comments}`}><MessageSquare size={14} aria-hidden="true" />{issue.commentCount}</span>}
              </li>
            );
          })}
        </ul>
      )}
      {total > pageSize && (
        <div className={`${styles.pagination} ${issueStyles.pagination}`} data-mega-issues="pagination">
          <button data-mega-issues="page-prev" disabled={page <= 1} onClick={onPreviousPage} type="button">{t.workspace.clsList.pagination.previous}</button>
          <span data-mega-issues="page-status">{t.workspace.clsList.pagination.pageStatus.replace("{page}", String(page)).replace("{total}", String(totalPages))}</span>
          <button data-mega-issues="page-next" disabled={page >= totalPages} onClick={onNextPage} type="button">{t.workspace.clsList.pagination.next}</button>
        </div>
      )}
    </>
  );
}
