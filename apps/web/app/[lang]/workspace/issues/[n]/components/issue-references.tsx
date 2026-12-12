"use client";

import { CircleDot, FileText, GitPullRequest, Link2 } from "lucide-react";
import Link from "next/link";
import { Fragment } from "react";

import styles from "../issue-detail.module.css";

export interface IssueBacklinkItem {
  readonly sourceType: string;
  readonly sourceId: string;
  readonly sourceTitle: string;
  readonly contextSummary: string | null;
  readonly createdAt?: string;
  readonly href: string;
  readonly targetBlockId?: string;
  readonly targetBlockSummary?: string;
  readonly sourceBlockId?: string;
  readonly sourcePath?: readonly string[];
}

export type IssueReferenceKind = "doc" | "cl" | "issue" | "other";

export interface IssueReferencesLabels {
  readonly empty: string;
  readonly title: string;
  readonly typeCl: string;
  readonly typeDoc: string;
  readonly typeIssue: string;
  readonly typeOther: string;
  readonly commentHint?: string;
  readonly error?: string;
  readonly retry?: string;
}

export interface IssueReferencesProps {
  readonly isError?: boolean;
  readonly isPending: boolean;
  readonly items?: readonly IssueBacklinkItem[];
  readonly labels: IssueReferencesLabels;
  readonly loadingLabel: string;
  readonly onRetry?: () => void;
  readonly workspaceBase: string;
}

export interface GroupedIssueReference {
  readonly entityId: string;
  readonly items: IssueBacklinkItem[];
  readonly key: string;
  readonly kind: IssueReferenceKind;
  readonly sourceTitle: string;
  readonly titleHref: string;
}

export interface IssueSidebarDocRef {
  readonly href: string;
  readonly id: string;
  readonly title: string;
}

export interface IssueSidebarClRef {
  readonly href: string;
  readonly publicId: string;
  readonly title: string;
}

export interface IssueSidebarRefs {
  readonly cls: readonly IssueSidebarClRef[];
  readonly docs: readonly IssueSidebarDocRef[];
}

function decodeURIComponentSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function nonEmptyText(value: string | null | undefined): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

/** Resolve a workspace-relative path against `workspaceBase`, preserving query & fragment. */
export function resolveWorkspaceHref(workspaceBase: string, href: string): string {
  const base = workspaceBase.replace(/\/+$/, "");
  const path = href.startsWith("/") ? href : `/${href}`;
  return `${base}${path}`;
}

/** Build the deep-link URL for a single backlink item (preserving `?block=`, `#block=`, or `#comment-`). */
export function resolveIssueReferenceHref(
  workspaceBase: string,
  item: Pick<IssueBacklinkItem, "href" | "sourceType" | "sourceBlockId">,
): string {
  const rawHref = item.href || "/";
  if (
    item.sourceType === "doc" &&
    item.sourceBlockId &&
    !rawHref.includes("block=") &&
    !rawHref.includes("#")
  ) {
    const separator = rawHref.includes("?") ? "&" : "?";
    return resolveWorkspaceHref(
      workspaceBase,
      `${rawHref}${separator}block=${encodeURIComponent(item.sourceBlockId)}`,
    );
  }
  return resolveWorkspaceHref(workspaceBase, rawHref);
}

/** Map raw `mega_content` source types into top-level reference categories. */
export function classifyIssueReferenceKind(sourceType: string): IssueReferenceKind {
  if (sourceType === "doc" || sourceType === "doc_comment") return "doc";
  if (sourceType === "cl" || sourceType === "cl_comment") return "cl";
  if (sourceType === "issue" || sourceType === "issue_comment") return "issue";
  return "other";
}

function resolveCanonicalSource(item: IssueBacklinkItem): {
  entityId: string;
  key: string;
  kind: IssueReferenceKind;
  titleHref: string;
} {
  const kind = classifyIssueReferenceKind(item.sourceType);
  const rawHref = item.href || "";
  const basePath = rawHref.split(/[?#]/, 1)[0] ?? "";

  if (kind === "doc") {
    if (item.sourceType === "doc" && item.sourceId) {
      return {
        entityId: item.sourceId,
        key: `doc:${item.sourceId}`,
        kind,
        titleHref: `/docs/${encodeURIComponent(item.sourceId)}`,
      };
    }
    const docMatch = /^\/docs\/([^/]+)$/.exec(basePath);
    if (docMatch?.[1]) {
      const entityId = decodeURIComponentSafe(docMatch[1]);
      return { entityId, key: `doc:${entityId}`, kind, titleHref: basePath };
    }
    return {
      entityId: item.sourceId,
      key: `${item.sourceType}:${item.sourceId}`,
      kind,
      titleHref: rawHref || "/docs",
    };
  }

  if (kind === "cl") {
    const clMatch = /^\/cls\/([^/]+)$/.exec(basePath);
    if (clMatch?.[1]) {
      const entityId = decodeURIComponentSafe(clMatch[1]);
      return { entityId, key: `cl:${entityId}`, kind, titleHref: basePath };
    }
    return {
      entityId: item.sourceId,
      key: `${item.sourceType}:${item.sourceId}`,
      kind,
      titleHref: rawHref || "/cls",
    };
  }

  if (kind === "issue") {
    const issueMatch = /^\/issues\/([^/]+)$/.exec(basePath);
    if (issueMatch?.[1]) {
      const entityId = decodeURIComponentSafe(issueMatch[1]);
      return { entityId, key: `issue:${entityId}`, kind, titleHref: basePath };
    }
    return {
      entityId: item.sourceId,
      key: `${item.sourceType}:${item.sourceId}`,
      kind,
      titleHref: rawHref || "/issues",
    };
  }

  return {
    entityId: item.sourceId,
    key: `${item.sourceType}:${item.sourceId}`,
    kind,
    titleHref: rawHref || "/",
  };
}

/** Group multiple references from the same Doc/CL/Issue into a single source entry. */
export function groupIssueBacklinks(items: readonly IssueBacklinkItem[]): GroupedIssueReference[] {
  const groups = new Map<string, GroupedIssueReference>();
  for (const item of items) {
    const canonical = resolveCanonicalSource(item);
    const title = nonEmptyText(item.sourceTitle) ?? (canonical.entityId || item.sourceId);
    const existing = groups.get(canonical.key);
    if (existing) {
      existing.items.push(item);
    } else {
      groups.set(canonical.key, {
        entityId: canonical.entityId,
        items: [item],
        key: canonical.key,
        kind: canonical.kind,
        sourceTitle: title,
        titleHref: canonical.titleHref,
      });
    }
  }
  return [...groups.values()];
}

/** Extract deduplicated Docs and unified CLs (merging `linkedClPublicIds` with CL backlinks) for the sidebar. */
export function extractIssueSidebarRefs(
  linkedClPublicIds: readonly string[] | undefined,
  backlinks: readonly IssueBacklinkItem[] | undefined,
): IssueSidebarRefs {
  const clsById = new Map<string, IssueSidebarClRef>();
  for (const publicId of linkedClPublicIds ?? []) {
    if (!publicId) continue;
    clsById.set(publicId, {
      href: `/cls/${encodeURIComponent(publicId)}`,
      publicId,
      title: publicId,
    });
  }

  const docsById = new Map<string, IssueSidebarDocRef>();
  for (const group of groupIssueBacklinks(Array.isArray(backlinks) ? backlinks : [])) {
    if (group.kind === "cl") {
      const clId = group.entityId || group.items[0]?.sourceId || "";
      if (!clId) continue;
      const existing = clsById.get(clId);
      clsById.set(clId, {
        href: group.titleHref,
        publicId: clId,
        title: group.sourceTitle || existing?.title || clId,
      });
    } else if (group.kind === "doc") {
      const docId = group.entityId || group.items[0]?.sourceId || "";
      if (!docId || docsById.has(docId)) continue;
      docsById.set(docId, {
        href: group.titleHref,
        id: docId,
        title: group.sourceTitle || docId,
      });
    }
  }

  return {
    cls: [...clsById.values()],
    docs: [...docsById.values()],
  };
}

function KindBadge({ kind, labels }: { readonly kind: IssueReferenceKind; readonly labels: IssueReferencesLabels }) {
  switch (kind) {
    case "doc":
      return (
        <span className={styles.kindBadge} data-kind="doc" data-mega-issues="reference-kind">
          <FileText aria-hidden="true" size={12} />
          {labels.typeDoc}
        </span>
      );
    case "cl":
      return (
        <span className={styles.kindBadge} data-kind="cl" data-mega-issues="reference-kind">
          <GitPullRequest aria-hidden="true" size={12} />
          {labels.typeCl}
        </span>
      );
    case "issue":
      return (
        <span className={styles.kindBadge} data-kind="issue" data-mega-issues="reference-kind">
          <CircleDot aria-hidden="true" size={12} />
          {labels.typeIssue}
        </span>
      );
    default:
      return (
        <span className={styles.kindBadge} data-kind="other" data-mega-issues="reference-kind">
          <Link2 aria-hidden="true" size={12} />
          {labels.typeOther}
        </span>
      );
  }
}

/** Referencing Docs and CLs panel displayed on the Issue detail page. */
export function IssueReferences({
  isError = false,
  isPending,
  items,
  labels,
  loadingLabel,
  onRetry,
  workspaceBase,
}: IssueReferencesProps) {
  const groups = groupIssueBacklinks(Array.isArray(items) ? items : []);

  return (
    <section aria-label={labels.title} className={styles.referencesCard} data-mega-issues="references">
      <header className={styles.referencesHeader}>
        <h2 className={styles.referencesTitle}>
          <Link2 aria-hidden="true" size={16} />
          {labels.title}
        </h2>
        {!isPending && !isError && groups.length > 0 ? (
          <span className={styles.referencesCount} data-mega-issues="references-count">
            {groups.length}
          </span>
        ) : null}
      </header>
      <div className={styles.referencesBody}>
        {isPending ? (
          <p className={styles.referencesStatus} data-mega-issues="references-loading">
            {loadingLabel}
          </p>
        ) : isError ? (
          <div className={styles.referencesStatus} data-mega-issues="references-error">
            <span>{labels.error ?? labels.empty}</span>
            {onRetry && labels.retry ? (
              <button
                className={styles.referencesRetry}
                data-mega-issues="references-retry"
                onClick={onRetry}
                type="button"
              >
                {labels.retry}
              </button>
            ) : null}
          </div>
        ) : groups.length === 0 ? (
          <p className={styles.referencesStatus} data-mega-issues="references-empty">
            {labels.empty}
          </p>
        ) : (
          <ul className={styles.referenceGroups}>
            {groups.map((group) => (
              <li
                className={styles.referenceGroup}
                data-kind={group.kind}
                data-mega-issues="reference-group"
                key={group.key}
              >
                <div className={styles.referenceGroupHeader}>
                  <KindBadge kind={group.kind} labels={labels} />
                  <Link
                    className={styles.referenceTitleLink}
                    data-mega-issues="reference-title"
                    href={resolveWorkspaceHref(workspaceBase, group.titleHref)}
                  >
                    {group.sourceTitle}
                    {group.items.length > 1 ? (
                      <sup className={styles.referenceCountSup}>{group.items.length}</sup>
                    ) : null}
                  </Link>
                  {group.kind === "cl" && group.entityId && group.entityId !== group.sourceTitle ? (
                    <code className={styles.referenceMetaId}>{group.entityId}</code>
                  ) : null}
                </div>
                <ul className={styles.referenceItems}>
                  {group.items.map((refItem, index) => {
                    const contextText = nonEmptyText(refItem.contextSummary);
                    const targetText = nonEmptyText(refItem.targetBlockSummary);
                    const hasSummaries = Boolean(contextText || targetText);
                    const pathSegments = Array.isArray(refItem.sourcePath) ? refItem.sourcePath : [];
                    const isComment = refItem.sourceType.endsWith("_comment");
                    return (
                      <li
                        className={styles.referenceItem}
                        data-mega-issues="reference-item"
                        key={`${refItem.sourceType}:${refItem.sourceId}:${refItem.sourceBlockId ?? index}`}
                      >
                        {pathSegments.length > 0 ? (
                          <div className={styles.referencePath} data-mega-issues="reference-path">
                            {pathSegments.map((segment, segIndex) => (
                              <Fragment key={segIndex}>
                                {segIndex > 0 ? <span aria-hidden="true"> › </span> : null}
                                <span>{segment}</span>
                              </Fragment>
                            ))}
                          </div>
                        ) : null}
                        <Link
                          className={styles.referenceItemLink}
                          data-mega-issues="reference-item-link"
                          href={resolveIssueReferenceHref(workspaceBase, refItem)}
                        >
                          {isComment && labels.commentHint ? (
                            <span className={styles.referenceCommentTag}>{labels.commentHint}</span>
                          ) : null}
                          {hasSummaries ? (
                            <>
                              {contextText ? (
                                <span data-mega-issues="reference-summary">{contextText}</span>
                              ) : null}
                              {targetText ? (
                                <span className={styles.referenceTargetSummary} data-mega-issues="reference-summary">
                                  {targetText}
                                </span>
                              ) : null}
                            </>
                          ) : (
                            refItem.sourceTitle || group.sourceTitle
                          )}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
