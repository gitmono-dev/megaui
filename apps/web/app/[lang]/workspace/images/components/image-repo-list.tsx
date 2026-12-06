"use client";

import { Package, Search, X } from "lucide-react";
import { WorkspaceLoading } from "../../components/workspace-loading";
import type { ImageRepositorySummary, ImagesText } from "../types";
import {
  formatBytes,
  formatExactDateTime,
  formatRelativeTime,
  interpolate,
} from "./image-format";
import { PaginationBar } from "./pagination-bar";
import styles from "../images.module.css";

interface ImageRepoListProps {
  text: ImagesText;
  locale: string;
  search: string;
  onSearchChange: (next: string) => void;
  repositories: ImageRepositorySummary[];
  total: number | undefined;
  page: number;
  perPage: number;
  isPaginatedMode: boolean;
  isPending: boolean;
  isFetching: boolean;
  isError: boolean;
  serviceDisabled: boolean;
  hasLegacyMore: boolean;
  isFetchingLegacyMore: boolean;
  onRetry: () => void;
  onPageChange: (nextPage: number) => void;
  onPerPageChange: (nextPerPage: number) => void;
  onLoadMoreLegacy: () => void;
  onSelectRepository: (repoName: string) => void;
}

export function ImageRepoList({
  text,
  locale,
  search,
  onSearchChange,
  repositories,
  total,
  page,
  perPage,
  isPaginatedMode,
  isPending,
  isFetching,
  isError,
  serviceDisabled,
  hasLegacyMore,
  isFetchingLegacyMore,
  onRetry,
  onPageChange,
  onPerPageChange,
  onLoadMoreLegacy,
  onSelectRepository,
}: ImageRepoListProps) {
  const countLabel =
    total === undefined
      ? null
      : total === 1
        ? text.repositoryCountSingular
        : interpolate(text.repositoryCount, { count: total });

  return (
    <div className={styles.listContainer}>
      <header className={styles.listHeader}>
        <div className={styles.listHeaderText}>
          <h1>{text.title}</h1>
          <p className={styles.pageDescription}>{text.description}</p>
        </div>
        {countLabel && !serviceDisabled && !isError ? (
          <span className={styles.totalPill} data-mega-images="repo-count">
            {countLabel}
          </span>
        ) : null}
      </header>

      <div className={styles.toolbar}>
        <div className={styles.searchField}>
          <Search size={15} className={styles.searchIcon} aria-hidden="true" />
          <input
            type="search"
            aria-label={text.search}
            placeholder={text.search}
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            className={styles.searchInput}
          />
          {search ? (
            <button
              type="button"
              data-mega-control="images-search-clear"
              aria-label="Clear"
              className={styles.clearSearchButton}
              onClick={() => onSearchChange("")}
            >
              <X size={14} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      {isPending ? (
        <WorkspaceLoading label={text.loading} />
      ) : isError ? (
        <div role="alert" className={styles.alertCard}>
          <p>{text.unavailable}</p>
          <button type="button" onClick={onRetry}>
            {text.retry}
          </button>
        </div>
      ) : serviceDisabled ? (
        <div role="status" data-mega-images="disabled" className={styles.emptyCard}>
          <p className={styles.mutedText}>{text.notEnabled}</p>
        </div>
      ) : repositories.length === 0 ? (
        <div className={styles.emptyCard}>
          <p className={styles.mutedText}>{text.empty}</p>
        </div>
      ) : (
        <section className={styles.tableCard} data-mega-images="repo-list">
          <div className={styles.tableScroll}>
            <table className={styles.repoTable}>
              <thead>
                <tr>
                  <th>{text.columnRepository}</th>
                  <th>{text.columnLatestTag}</th>
                  <th className={styles.alignRight}>{text.columnSize}</th>
                  <th className={styles.alignRight}>{text.columnLastPushed}</th>
                </tr>
              </thead>
              <tbody>
                {repositories.map((repo) => {
                  const exactPushed = formatExactDateTime(repo.lastPushedAt, locale);
                  const relativePushed = formatRelativeTime(repo.lastPushedAt, text);
                  const tagCountLabel =
                    repo.tagCount === null
                      ? null
                      : repo.tagCount === 1
                        ? text.tagCountSingular
                        : interpolate(text.tagCount, { count: repo.tagCount });

                  return (
                    <tr key={repo.name} data-mega-images="repo-row">
                      <td className={styles.repoCell}>
                        <div className={styles.repoNameWrap}>
                          <Package
                            size={15}
                            className={styles.repoRowIcon}
                            aria-hidden="true"
                          />
                          <button
                            type="button"
                            data-mega-control="images-repo-link"
                            className={styles.repoNameButton}
                            onClick={() => onSelectRepository(repo.name)}
                          >
                            {repo.name}
                          </button>
                        </div>
                      </td>
                      <td className={styles.latestTagCell}>
                        {repo.latestTag ? (
                          <div className={styles.tagCellGroup}>
                            <span className={styles.tagBadge}>
                              <span className={styles.statusDot} aria-hidden="true" />
                              <code className={styles.tagCode}>{repo.latestTag}</code>
                            </span>
                            {tagCountLabel ? (
                              <span className={styles.tagCountHint}>{tagCountLabel}</span>
                            ) : null}
                          </div>
                        ) : repo.tagCount === 0 ? (
                          <span className={styles.mutedText}>{text.noLatestTag}</span>
                        ) : (
                          <span className={styles.mutedText}>—</span>
                        )}
                      </td>
                      <td className={`${styles.alignRight} ${styles.numericCell}`}>
                        {formatBytes(repo.repositorySizeBytes)}
                      </td>
                      <td
                        className={`${styles.alignRight} ${styles.pushedCell}`}
                        title={exactPushed || undefined}
                      >
                        {relativePushed}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {isPaginatedMode && total !== undefined ? (
            <PaginationBar
              page={page}
              perPage={perPage}
              total={total}
              itemCount={repositories.length}
              text={text}
              onPageChange={onPageChange}
              onPerPageChange={onPerPageChange}
              isFetching={isFetching}
            />
          ) : null}
        </section>
      )}

      {!isPaginatedMode && hasLegacyMore ? (
        <div className={styles.legacyMoreRow}>
          <button
            type="button"
            disabled={isFetchingLegacyMore}
            onClick={onLoadMoreLegacy}
          >
            {text.more}
          </button>
        </div>
      ) : null}
    </div>
  );
}
