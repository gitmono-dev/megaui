"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FileText, GitPullRequest } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import type { Issue, IssuePropertiesInput } from "@megaui/core";
import { megaPatch, megaQueryKeys } from "@megaui/ui/query";
import { MEGA_SPACING_TOKENS, MEGA_TOKENS } from "@megaui/ui/tokens";

import { useTranslation } from "@/hooks/use-translation";
import { IssueProperties } from "../../new/issue-properties";
import newStyles from "../../new/issue-composer.module.css";
import styles from "../issue-detail.module.css";
import {
  extractIssueSidebarRefs,
  resolveWorkspaceHref,
  type IssueBacklinkItem,
} from "./issue-references";

interface IssueSidebarProps {
  readonly backlinks?: readonly IssueBacklinkItem[];
  readonly backlinksPending?: boolean;
  readonly canEdit?: boolean;
  readonly issue: Issue;
  readonly linkedClsLabel: string;
  readonly noneLabel: string;
  readonly packageLabel: string;
}

interface IssueSidebarMetaProps {
  readonly backlinks?: readonly IssueBacklinkItem[];
  readonly backlinksPending: boolean;
  readonly issue: Issue;
  readonly linkedClsLabel: string;
  readonly loadingLabel: string;
  readonly noneLabel: string;
  readonly packageLabel: string;
  readonly packageTopMargin: string;
  readonly referencingDocsLabel: string;
  readonly workspaceBase: string;
}

function IssueSidebarMeta({
  backlinks,
  backlinksPending,
  issue,
  linkedClsLabel,
  loadingLabel,
  noneLabel,
  packageLabel,
  packageTopMargin,
  referencingDocsLabel,
  workspaceBase,
}: IssueSidebarMetaProps) {
  const { cls, docs } = extractIssueSidebarRefs(issue.linkedClPublicIds, backlinks);

  return (
    <>
      {issue.packageId ? (
        <p style={{ margin: `${packageTopMargin} 0 0` }}>
          <strong>{packageLabel}</strong>: {issue.packageId}
        </p>
      ) : null}
      <div className={styles.sidebarSection} data-mega-issues="sidebar-cls">
        <strong>{linkedClsLabel}</strong>
        {cls.length > 0 ? (
          <ul className={styles.sidebarList}>
            {cls.map((cl) => (
              <li key={cl.publicId}>
                <Link
                  className={styles.sidebarLink}
                  href={resolveWorkspaceHref(workspaceBase, cl.href)}
                >
                  <GitPullRequest aria-hidden="true" size={12} />
                  <span>
                    {cl.title && cl.title !== cl.publicId
                      ? `${cl.title} (${cl.publicId})`
                      : cl.publicId}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <div className={styles.sidebarEmpty}>
            {backlinksPending ? loadingLabel : noneLabel}
          </div>
        )}
      </div>
      <div className={styles.sidebarSection} data-mega-issues="sidebar-docs">
        <strong>{referencingDocsLabel}</strong>
        {docs.length > 0 ? (
          <ul className={styles.sidebarList}>
            {docs.map((doc) => (
              <li key={doc.id}>
                <Link
                  className={styles.sidebarLink}
                  href={resolveWorkspaceHref(workspaceBase, doc.href)}
                >
                  <FileText aria-hidden="true" size={12} />
                  <span>{doc.title}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <div className={styles.sidebarEmpty}>
            {backlinksPending ? loadingLabel : noneLabel}
          </div>
        )}
      </div>
      <p data-mega-issues="watchers" style={{ margin: `${MEGA_SPACING_TOKENS[6]} 0 0` }}>
        watchers: {issue.watcherIds.length}
      </p>
    </>
  );
}

export function IssueSidebar({
  backlinks,
  backlinksPending = false,
  canEdit = false,
  issue,
  linkedClsLabel,
  noneLabel,
  packageLabel,
}: IssueSidebarProps) {
  const { t, locale } = useTranslation();
  const queryClient = useQueryClient();
  const labels = t.workspace.issues.properties;
  const workspaceBase = `/${locale}/workspace`;
  const [updateError, setUpdateError] = useState<string | null>(null);

  const patchMutation = useMutation({
    mutationFn: (patch: Partial<IssuePropertiesInput>) =>
      megaPatch<Issue>(["issues", String(issue.number)], patch),
    onMutate: () => setUpdateError(null),
    onSuccess: (updated) => {
      queryClient.setQueryData(megaQueryKeys.issue(issue.number), updated);
      if (updated.publicId) {
        queryClient.setQueryData(megaQueryKeys.issue(updated.publicId), updated);
        void queryClient.invalidateQueries({ queryKey: megaQueryKeys.issue(updated.publicId) });
      }
      void queryClient.invalidateQueries({ queryKey: megaQueryKeys.issue(issue.number) });
      void queryClient.invalidateQueries({ queryKey: megaQueryKeys.issues() });
    },
    onError: () => {
      setUpdateError(t.errors.mega.internal);
    },
  });

  const currentValues: IssuePropertiesInput = {
    workflowStatus: issue.workflowStatus,
    assigneeIds: issue.assignees.map((member) => member.id),
    labels: issue.labels.map((lbl) => lbl.name),
    issueType: issue.issueType ?? null,
    priority: issue.priority,
    projects: issue.projects ? [...issue.projects] : [],
    milestoneTitle: issue.milestone?.title ?? null,
  };

  const sidebarStyle = {
    marginTop: `calc(${MEGA_SPACING_TOKENS[8]} * 2)`,
    padding: MEGA_SPACING_TOKENS[8],
  };

  if (canEdit) {
    return (
      <aside className={newStyles.sidebar} data-mega-issues="sidebar" style={sidebarStyle}>
        {updateError ? (
          <p role="alert" style={{ color: MEGA_TOKENS.danger, fontSize: 12, marginTop: 0 }}>
            {updateError}
          </p>
        ) : null}
        <IssueProperties
          asAside={false}
          disabled={patchMutation.isPending}
          onChange={(patch) => patchMutation.mutate(patch)}
          value={currentValues}
        />
        <IssueSidebarMeta
          backlinks={backlinks}
          backlinksPending={backlinksPending}
          issue={issue}
          linkedClsLabel={linkedClsLabel}
          loadingLabel={t.workspace.issues.loading}
          noneLabel={noneLabel}
          packageLabel={packageLabel}
          packageTopMargin={MEGA_SPACING_TOKENS[8]}
          referencingDocsLabel={t.workspace.issues.detail.sidebar.referencingDocs}
          workspaceBase={workspaceBase}
        />
      </aside>
    );
  }

  const properties = [
    [
      t.workspace.issues.create.status,
      issue.workflowStatus && t.workspace.issues.create.statuses[issue.workflowStatus],
    ],
    [labels.assignees, issue.assignees.map((user) => user.displayName).join(", ")],
    [labels.labels, issue.labels.map((label) => label.name).join(", ")],
    [
      labels.type,
      issue.issueType &&
        (labels.types[issue.issueType as keyof typeof labels.types] ?? issue.issueType),
    ],
    [labels.priority, issue.priority],
    [labels.projects, issue.projects?.join(", ")],
    [labels.milestone, issue.milestone?.title],
  ];

  return (
    <aside data-mega-issues="sidebar" style={sidebarStyle}>
      <dl style={{ margin: 0, overflowWrap: "anywhere" }}>
        {properties.map(([name, value]) => (
          <div
            key={name}
            style={{ borderBottom: `1px solid ${MEGA_TOKENS.border}`, padding: "12px 0" }}
          >
            <dt style={{ color: MEGA_TOKENS.muted, fontWeight: 600 }}>{name}</dt>
            <dd style={{ margin: "8px 0 0" }}>{value || noneLabel}</dd>
          </div>
        ))}
      </dl>
      <IssueSidebarMeta
        backlinks={backlinks}
        backlinksPending={backlinksPending}
        issue={issue}
        linkedClsLabel={linkedClsLabel}
        loadingLabel={t.workspace.issues.loading}
        noneLabel={noneLabel}
        packageLabel={packageLabel}
        packageTopMargin="0"
        referencingDocsLabel={t.workspace.issues.detail.sidebar.referencingDocs}
        workspaceBase={workspaceBase}
      />
    </aside>
  );
}
