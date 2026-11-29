import { ArrowDownWideNarrow, ChevronDown, CircleCheck, CircleDot, Search } from "lucide-react";
import type { ReactNode } from "react";
import { parseQuery } from "@megaui/core";

import { useTranslation } from "@/hooks/use-translation";
import styles from "../../cls/cl-list.module.css";
import issueStyles from "../issue-list.module.css";

const ISSUE_SORTS = ["updated-desc", "created-desc", "created-asc", "priority-desc"] as const;
export type IssueSort = (typeof ISSUE_SORTS)[number];

interface IssueListControlsProps {
  readonly children: ReactNode;
  readonly onNewIssue: () => void;
  readonly onQueryChange: (value: string) => void;
  readonly onSortChange: (sort: IssueSort) => void;
  readonly onStateChange: (state: "open" | "closed") => void;
  readonly query: string;
  readonly sort: NonNullable<ReturnType<typeof parseQuery>["sort"]> | undefined;
  readonly state: "open" | "closed";
  readonly total: number;
}

export function IssueListControls({ children, onNewIssue, onQueryChange, onSortChange, onStateChange, query, sort, state, total }: IssueListControlsProps) {
  const { t } = useTranslation();
  const issuesText = t.workspace.issues;

  return (
    <>
      <header className={issueStyles.header}>
        <h1 className={styles.heading} data-mega-issues="title">{issuesText.title}</h1>
        <button data-mega-issues="new" onClick={onNewIssue} type="button">{issuesText.newIssue}</button>
      </header>
      <label className={styles.search}>
        <Search aria-hidden="true" />
        <input
          aria-label={issuesText.filterAriaLabel}
          data-mega-issues="filter"
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder={issuesText.filterPlaceholder}
          type="search"
          value={query}
        />
      </label>
      <section className={styles.panel} aria-label={issuesText.title}>
        <div className={styles.toolbar} data-mega-issues="tabs">
          <div className={styles.scopes} role="group" aria-label={t.workspace.clsList.dropdowns.state}>
            {([ ["open", CircleDot, issuesText.openTab], ["closed", CircleCheck, issuesText.closedTab] ] as const).map(([key, Icon, label]) => (
              <button
                aria-pressed={state === key}
                className={styles.scope}
                data-mega-control=""
                data-mega-issues={state === key ? "tab-active" : "tab"}
                data-tab={key}
                key={key}
                onClick={() => onStateChange(key)}
                type="button"
              >
                <Icon size={15} aria-hidden="true" />
                {label}
                {state === key && <span>{total}</span>}
              </button>
            ))}
          </div>
          <label className={styles.sort}>
            <ArrowDownWideNarrow aria-hidden="true" />
            <select
              aria-label={issuesText.dropdowns.sort}
              data-mega-issues="sort"
              onChange={(event) => {
                const selected = ISSUE_SORTS.find((value) => value === event.target.value);
                if (selected) onSortChange(selected);
              }}
              value={sort ?? "updated-desc"}
            >
              {ISSUE_SORTS.map((key) => <option key={key} value={key}>{issuesText.dropdowns.sorts[key]}</option>)}
            </select>
            <ChevronDown aria-hidden="true" />
          </label>
        </div>
        {children}
      </section>
    </>
  );
}
