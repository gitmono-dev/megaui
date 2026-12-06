"use client";

import { useCallback, useMemo, useState } from "react";
import { Check, Copy, Globe, Info, Layers, Search, Terminal, X } from "lucide-react";
import { WorkspaceLoading } from "../../components/workspace-loading";
import type {
  ImageDetailTab,
  ImageRepositoryDetailResponse,
  ImageTagMetadata,
  ImagesText,
} from "../types";
import {
  buildPullCommand,
  buildPushCommand,
  formatBytes,
  formatExactDateTime,
  formatPlatform,
  formatRelativeTime,
  interpolate,
  shortDigest,
} from "./image-format";
import { OsIcon } from "./os-icon";
import { PaginationBar } from "./pagination-bar";
import styles from "../images.module.css";

interface ImageRepoDetailProps {
  repository: string;
  text: ImagesText;
  locale: string;
  activeTab: ImageDetailTab;
  onTabChange: (tab: ImageDetailTab) => void;
  onBack: () => void;
  detail: ImageRepositoryDetailResponse | undefined;
  tagSearch: string;
  onTagSearchChange: (next: string) => void;
  tagsPage: number;
  tagsPerPage: number;
  onTagsPageChange: (nextPage: number) => void;
  onTagsPerPageChange: (nextPerPage: number) => void;
  isPending: boolean;
  isFetching: boolean;
  isError: boolean;
  serviceDisabled: boolean;
  onRetry: () => void;
}

function normalizeTags(detail: ImageRepositoryDetailResponse | undefined): ImageTagMetadata[] {
  if (!detail) return [];
  if (detail.tags) return detail.tags;
  return detail.items.map((tag) => ({
    tag,
    digest: "",
    pushedAt: null,
    mediaType: null,
    artifactType: "Image",
    sizeBytes: null,
    platforms: [],
  }));
}

export function ImageRepoDetail({
  repository,
  text,
  locale,
  activeTab,
  onTabChange,
  onBack,
  detail,
  tagSearch,
  onTagSearchChange,
  tagsPage,
  tagsPerPage,
  onTagsPageChange,
  onTagsPerPageChange,
  isPending,
  isFetching,
  isError,
  serviceDisabled,
  onRetry,
}: ImageRepoDetailProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const copyText = useCallback((key: string, value: string) => {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(value).catch(() => {});
    }
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((current) => (current === key ? null : current));
    }, 1800);
  }, []);

  const allTags = useMemo(() => normalizeTags(detail), [detail]);
  const visibleTags = useMemo(() => {
    if (activeTab === "general") {
      return allTags.slice(0, 5);
    }
    // When backed by legacy tags/list (no server-side filtering), filter client-side.
    if (!detail?.tags && tagSearch.trim()) {
      const q = tagSearch.trim().toLocaleLowerCase();
      return allTags.filter((item) => item.tag.toLocaleLowerCase().includes(q));
    }
    return allTags;
  }, [activeTab, allTags, detail?.tags, tagSearch]);

  const effectiveTagCount = detail?.tagCount ?? detail?.total ?? allTags.length;
  const effectiveFilteredTotal = detail?.total ?? visibleTags.length;
  const latestTag = detail?.latestTag ?? allTags[0]?.tag ?? null;
  const latestDigest = allTags[0]?.digest || "";
  const registryHost = detail?.registryHost;
  const pushCommand = buildPushCommand(registryHost, repository);
  const pullCommand = buildPullCommand(registryHost, repository, latestTag);

  const uniquePlatforms = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const tag of allTags) {
      for (const platform of tag.platforms) {
        const label = formatPlatform(platform);
        if (!seen.has(label)) {
          seen.add(label);
          list.push(label);
        }
      }
    }
    return list;
  }, [allTags]);

  const repoLeafName = repository.includes("/")
    ? repository.slice(repository.lastIndexOf("/") + 1)
    : repository;

  const exactLastPushed = formatExactDateTime(detail?.lastPushedAt, locale);
  const relativeLastPushed = detail?.lastPushedAt
    ? formatRelativeTime(detail.lastPushedAt, text)
    : null;
  const hasRichRepoSize =
    detail?.repositorySizeBytes !== undefined && detail?.repositorySizeBytes !== null;

  const handleInspectTag = (tagName: string) => {
    onTagSearchChange(tagName);
    onTabChange("tags");
  };

  return (
    <div className={styles.detailContainer} data-mega-images="detail">
      <nav aria-label="Breadcrumb" className={styles.breadcrumb}>
        <button
          type="button"
          data-mega-control="images-breadcrumb"
          aria-label={text.back}
          className={styles.breadcrumbLink}
          onClick={onBack}
        >
          {text.repositories}
        </button>
        <span className={styles.breadcrumbSep} aria-hidden="true">
          /
        </span>
        <button
          type="button"
          data-mega-control="images-breadcrumb"
          className={styles.breadcrumbLink}
          onClick={() => {
            onTagSearchChange("");
            onTabChange("general");
          }}
        >
          {repoLeafName}
        </button>
        <span className={styles.breadcrumbSep} aria-hidden="true">
          /
        </span>
        <span className={styles.breadcrumbCurrent}>
          {activeTab === "general" ? text.tabGeneral : text.tabTags}
        </span>
      </nav>

      <header className={styles.detailHeader}>
        <div className={styles.detailHeaderLeft}>
          <div className={styles.detailTitleRow}>
            <h1>{repository}</h1>
            <span
              className={styles.visibilityIcon}
              title={text.publicRepository}
              aria-label={text.publicRepository}
            >
              <Globe size={18} aria-hidden="true" />
            </span>
          </div>

          <div className={styles.detailMetaStrip}>
            {relativeLastPushed ? (
              <span title={exactLastPushed || undefined}>
                {interpolate(text.lastPushedAt, { time: relativeLastPushed })}
              </span>
            ) : null}
            {relativeLastPushed && hasRichRepoSize ? (
              <span className={styles.metaDot} aria-hidden="true">
                ·
              </span>
            ) : null}
            {hasRichRepoSize ? (
              <span>
                {interpolate(text.repositorySize, {
                  size: formatBytes(detail?.repositorySizeBytes),
                })}
              </span>
            ) : null}
            {(relativeLastPushed || hasRichRepoSize) && detail ? (
              <span className={styles.metaDot} aria-hidden="true">
                ·
              </span>
            ) : null}
            {detail ? (
              <span>
                {effectiveTagCount === 1
                  ? text.tagCountSingular
                  : interpolate(text.tagCount, { count: effectiveTagCount })}
              </span>
            ) : null}
          </div>

          <p className={styles.detailSubtitle}>{text.registrySubtitle}</p>
        </div>

        <aside className={styles.dockerCommandsCard} aria-label={text.dockerCommands}>
          <div className={styles.dockerCommandsTitle}>{text.dockerCommands}</div>
          <p className={styles.dockerCommandsHint}>{text.pushTagHint}</p>
          <div className={styles.commandBox}>
            <code className={styles.commandCode}>{pushCommand}</code>
            <button
              type="button"
              data-mega-control="images-copy"
              className={styles.copyIconButton}
              aria-label={copiedKey === "push" ? text.copied : text.copyCommand}
              title={copiedKey === "push" ? text.copied : text.copyCommand}
              onClick={() => copyText("push", pushCommand)}
            >
              {copiedKey === "push" ? (
                <Check size={15} className={styles.copiedIcon} aria-hidden="true" />
              ) : (
                <Copy size={15} aria-hidden="true" />
              )}
            </button>
          </div>
        </aside>
      </header>

      <div role="tablist" className={styles.tabBar} aria-label={repository}>
        <button
          type="button"
          role="tab"
          data-mega-control="images-tab"
          aria-selected={activeTab === "general"}
          className={
            activeTab === "general"
              ? `${styles.tabButton} ${styles.tabButtonActive}`
              : styles.tabButton
          }
          onClick={() => onTabChange("general")}
        >
          {text.tabGeneral}
        </button>
        <button
          type="button"
          role="tab"
          data-mega-control="images-tab"
          aria-selected={activeTab === "tags"}
          className={
            activeTab === "tags"
              ? `${styles.tabButton} ${styles.tabButtonActive}`
              : styles.tabButton
          }
          onClick={() => onTabChange("tags")}
        >
          <span>{text.tabTags}</span>
          {detail ? (
            <span className={styles.tabCountBadge}>{effectiveTagCount}</span>
          ) : null}
        </button>
      </div>

      {isPending && !detail ? (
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
      ) : activeTab === "general" ? (
        <div className={styles.tabPanelStack} role="tabpanel">
          <section className={styles.detailCard} data-mega-images="detail-tags-card">
            <div className={styles.cardHeaderRow}>
              <h2 className={styles.cardTitle}>{text.tags}</h2>
              <span className={styles.ociBadge}>
                <Layers size={13} aria-hidden="true" />
                <span>{text.ociBadge}</span>
              </span>
            </div>

            <p className={styles.cardSummary}>
              {interpolate(text.tagsSummary, { count: effectiveTagCount })}
            </p>

            {visibleTags.length === 0 ? (
              <p className={styles.mutedText}>{text.noTags}</p>
            ) : (
              <div className={styles.tableScroll}>
                <table className={styles.tagsTable}>
                  <thead>
                    <tr>
                      <th>{text.columnTag}</th>
                      <th>{text.columnOs}</th>
                      <th>{text.columnType}</th>
                      <th className={styles.alignRight}>{text.columnSize}</th>
                      <th className={styles.alignRight}>{text.columnPushed}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleTags.map((row) => (
                      <tr key={row.tag}>
                        <td>
                          <div className={styles.tagNameCell}>
                            <span className={styles.statusDot} aria-hidden="true" />
                            <button
                              type="button"
                              data-mega-control="images-tag-link"
                              className={styles.tagLinkButton}
                              onClick={() => handleInspectTag(row.tag)}
                            >
                              {row.tag}
                            </button>
                          </div>
                        </td>
                        <td>
                          <PlatformsCell platforms={row.platforms} />
                        </td>
                        <td>
                          <span
                            className={styles.typeDotted}
                            title={row.mediaType ?? undefined}
                          >
                            {row.artifactType === "Artifact"
                              ? text.typeArtifact
                              : text.typeImage}
                          </span>
                        </td>
                        <td className={`${styles.alignRight} ${styles.numericCell}`}>
                          {formatBytes(row.sizeBytes)}
                        </td>
                        <td
                          className={`${styles.alignRight} ${styles.pushedCell}`}
                          title={formatExactDateTime(row.pushedAt, locale) || undefined}
                        >
                          {formatRelativeTime(row.pushedAt, text)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {effectiveTagCount > 0 ? (
              <div className={styles.cardFooter}>
                <button
                  type="button"
                  data-mega-control="images-see-all"
                  className={styles.seeAllButton}
                  onClick={() => {
                    onTagSearchChange("");
                    onTabChange("tags");
                  }}
                >
                  {text.seeAll}
                </button>
              </div>
            ) : null}
          </section>

          <section className={styles.detailCard} data-mega-images="detail-overview-card">
            <div className={styles.cardHeaderRow}>
              <div className={styles.overviewTitleGroup}>
                <h2 className={styles.cardTitle}>{text.overviewTitle}</h2>
                <span className={styles.overviewBadge}>
                  <Info size={13} aria-hidden="true" />
                  <span>{text.overviewBadge}</span>
                </span>
              </div>
            </div>

            <p className={styles.overviewDescription}>{text.overviewDescription}</p>

            <div className={styles.overviewPullBlock}>
              <div className={styles.overviewPullLabel}>
                <Terminal size={14} aria-hidden="true" />
                <span>{text.pullTagHint}</span>
              </div>
              <div className={styles.commandBox}>
                <code className={styles.commandCode}>{pullCommand}</code>
                <button
                  type="button"
                  data-mega-control="images-copy"
                  className={styles.copyIconButton}
                  aria-label={copiedKey === "pull" ? text.copied : text.copyCommand}
                  title={copiedKey === "pull" ? text.copied : text.copyCommand}
                  onClick={() => copyText("pull", pullCommand)}
                >
                  {copiedKey === "pull" ? (
                    <Check size={15} className={styles.copiedIcon} aria-hidden="true" />
                  ) : (
                    <Copy size={15} aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <dl className={styles.overviewGrid}>
              <div className={styles.overviewItem}>
                <dt>{text.overviewRegistry}</dt>
                <dd className={styles.monoValue}>{registryHost ?? "—"}</dd>
              </div>
              <div className={styles.overviewItem}>
                <dt>{text.overviewLatestDigest}</dt>
                <dd className={styles.digestRow}>
                  {latestDigest ? (
                    <>
                      <code className={styles.monoValue} title={latestDigest}>
                        {shortDigest(latestDigest)}
                      </code>
                      <button
                        type="button"
                        data-mega-control="images-copy"
                        className={styles.inlineCopyButton}
                        aria-label={
                          copiedKey === "latest-digest" ? text.copied : text.copyDigest
                        }
                        title={
                          copiedKey === "latest-digest" ? text.copied : text.copyDigest
                        }
                        onClick={() => copyText("latest-digest", latestDigest)}
                      >
                        {copiedKey === "latest-digest" ? (
                          <Check size={13} className={styles.copiedIcon} aria-hidden="true" />
                        ) : (
                          <Copy size={13} aria-hidden="true" />
                        )}
                      </button>
                    </>
                  ) : (
                    <span className={styles.mutedText}>—</span>
                  )}
                </dd>
              </div>
              <div className={styles.overviewItem}>
                <dt>{text.overviewPlatforms}</dt>
                <dd>
                  {uniquePlatforms.length > 0 ? (
                    <span className={styles.monoValue}>{uniquePlatforms.join(", ")}</span>
                  ) : (
                    <span className={styles.mutedText}>—</span>
                  )}
                </dd>
              </div>
              <div className={styles.overviewItem}>
                <dt>{text.overviewSize}</dt>
                <dd className={styles.numericCell}>
                  {formatBytes(detail?.repositorySizeBytes)}
                </dd>
              </div>
            </dl>
          </section>
        </div>
      ) : (
        <div className={styles.tabPanelStack} role="tabpanel">
          <div className={styles.toolbar}>
            <div className={styles.searchField}>
              <Search size={15} className={styles.searchIcon} aria-hidden="true" />
              <input
                type="search"
                aria-label={text.searchTags}
                placeholder={text.searchTags}
                value={tagSearch}
                onChange={(event) => onTagSearchChange(event.target.value)}
                className={styles.searchInput}
              />
              {tagSearch ? (
                <button
                  type="button"
                  data-mega-control="images-search-clear"
                  aria-label="Clear"
                  className={styles.clearSearchButton}
                  onClick={() => onTagSearchChange("")}
                >
                  <X size={14} aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </div>

          <section className={styles.detailCard} data-mega-images="detail-tags-full">
            {visibleTags.length === 0 ? (
              <p className={styles.mutedText}>{text.noTags}</p>
            ) : (
              <div className={styles.tableScroll}>
                <table className={styles.tagsTable}>
                  <thead>
                    <tr>
                      <th>{text.columnTag}</th>
                      <th>{text.columnOs}</th>
                      <th>{text.columnType}</th>
                      <th className={styles.alignRight}>{text.columnSize}</th>
                      <th className={styles.alignRight}>{text.columnPushed}</th>
                      <th className={styles.alignRight}>{text.columnActions}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleTags.map((row) => {
                      const rowPullCmd = buildPullCommand(registryHost, repository, row.tag);
                      const pullKey = `pull:${row.tag}`;
                      const digestKey = `digest:${row.tag}`;
                      return (
                        <tr key={row.tag}>
                          <td>
                            <div className={styles.tagFullCell}>
                              <div className={styles.tagNameCell}>
                                <span className={styles.statusDot} aria-hidden="true" />
                                <strong className={styles.tagStrong}>{row.tag}</strong>
                              </div>
                              {row.digest ? (
                                <div className={styles.tagDigestLine}>
                                  <code title={row.digest}>{shortDigest(row.digest)}</code>
                                  <button
                                    type="button"
                                    data-mega-control="images-copy"
                                    className={styles.inlineCopyButton}
                                    aria-label={
                                      copiedKey === digestKey ? text.copied : text.copyDigest
                                    }
                                    title={
                                      copiedKey === digestKey ? text.copied : text.copyDigest
                                    }
                                    onClick={() => copyText(digestKey, row.digest)}
                                  >
                                    {copiedKey === digestKey ? (
                                      <Check
                                        size={12}
                                        className={styles.copiedIcon}
                                        aria-hidden="true"
                                      />
                                    ) : (
                                      <Copy size={12} aria-hidden="true" />
                                    )}
                                  </button>
                                </div>
                              ) : null}
                            </div>
                          </td>
                          <td>
                            <PlatformsCell platforms={row.platforms} />
                          </td>
                          <td>
                            <span
                              className={styles.typeDotted}
                              title={row.mediaType ?? undefined}
                            >
                              {row.artifactType === "Artifact"
                                ? text.typeArtifact
                                : text.typeImage}
                            </span>
                          </td>
                          <td className={`${styles.alignRight} ${styles.numericCell}`}>
                            {formatBytes(row.sizeBytes)}
                          </td>
                          <td
                            className={`${styles.alignRight} ${styles.pushedCell}`}
                            title={formatExactDateTime(row.pushedAt, locale) || undefined}
                          >
                            {formatRelativeTime(row.pushedAt, text)}
                          </td>
                          <td className={styles.alignRight}>
                            <button
                              type="button"
                              data-mega-control="images-copy-pull"
                              className={styles.pullCopyButton}
                              aria-label={copiedKey === pullKey ? text.copied : text.copyPull}
                              title={rowPullCmd}
                              onClick={() => copyText(pullKey, rowPullCmd)}
                            >
                              {copiedKey === pullKey ? (
                                <>
                                  <Check
                                    size={13}
                                    className={styles.copiedIcon}
                                    aria-hidden="true"
                                  />
                                  <span>{text.copied}</span>
                                </>
                              ) : (
                                <>
                                  <Copy size={13} aria-hidden="true" />
                                  <span>{text.columnActions}</span>
                                </>
                              )}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {detail?.total !== undefined ? (
              <PaginationBar
                page={tagsPage}
                perPage={tagsPerPage}
                total={effectiveFilteredTotal}
                itemCount={visibleTags.length}
                text={text}
                onPageChange={onTagsPageChange}
                onPerPageChange={onTagsPerPageChange}
                isFetching={isFetching}
              />
            ) : null}
          </section>
        </div>
      )}
    </div>
  );
}

function PlatformsCell({ platforms }: { platforms: ImageTagMetadata["platforms"] }) {
  if (!platforms || platforms.length === 0) {
    return <span className={styles.mutedText}>—</span>;
  }
  return (
    <div className={styles.platformsList}>
      {platforms.map((platform) => {
        const label = formatPlatform(platform);
        return (
          <span key={label} className={styles.platformBadge} title={label}>
            <OsIcon os={platform.os} className={styles.osIcon} />
            <span className={styles.platformText}>{label}</span>
          </span>
        );
      })}
    </div>
  );
}
