"use client";

import Link from "next/link";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { Issue, IssuePropertiesInput } from "@megaui/core";
import { megaPatch, megaQueryKeys } from "@megaui/ui/query";
import { MEGA_SPACING_TOKENS, MEGA_TOKENS } from "@megaui/ui/tokens";

import { useTranslation } from "@/hooks/use-translation";
import { IssueProperties } from "../../new/issue-properties";
import newStyles from "../../new/issue-composer.module.css";

interface IssueSidebarProps {
  readonly issue: Issue;
  readonly linkedClsLabel: string;
  readonly noneLabel: string;
  readonly packageLabel: string;
  readonly canEdit?: boolean;
}

export function IssueSidebar({
  issue,
  linkedClsLabel,
  noneLabel,
  packageLabel,
  canEdit = false,
}: IssueSidebarProps) {
  const { t, locale } = useTranslation();
  const queryClient = useQueryClient();
  const labels = t.workspace.issues.properties;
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

  if (canEdit) {
    return (
      <aside
        className={newStyles.sidebar}
        data-mega-issues="sidebar"
        style={{
          marginTop: `calc(${MEGA_SPACING_TOKENS[8]} * 2)`,
          padding: MEGA_SPACING_TOKENS[8],
        }}
      >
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
        {issue.packageId ? (
          <p style={{ margin: `${MEGA_SPACING_TOKENS[8]} 0 0` }}>
            <strong>{packageLabel}</strong>: {issue.packageId}
          </p>
        ) : null}
        <p style={{ margin: `${MEGA_SPACING_TOKENS[6]} 0 0` }}>
          <strong>{linkedClsLabel}</strong>:{" "}
          {issue.linkedClPublicIds?.length
            ? issue.linkedClPublicIds.map((id, index) => (
                <span key={id}>
                  {index > 0 && ", "}
                  <Link
                    href={`/${locale}/workspace/cls/${id}`}
                    style={{ color: "var(--mega-doc-link)" }}
                  >
                    {id}
                  </Link>
                </span>
              ))
            : noneLabel}
        </p>
        <p data-mega-issues="watchers" style={{ margin: `${MEGA_SPACING_TOKENS[6]} 0 0` }}>
          watchers: {issue.watcherIds.length}
        </p>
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
    <aside
      data-mega-issues="sidebar"
      style={{
        marginTop: `calc(${MEGA_SPACING_TOKENS[8]} * 2)`,
        padding: MEGA_SPACING_TOKENS[8],
      }}
    >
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
      {issue.packageId ? (
        <p style={{ margin: 0 }}>
          <strong>{packageLabel}</strong>: {issue.packageId}
        </p>
      ) : null}
      <p style={{ margin: `${MEGA_SPACING_TOKENS[6]} 0 0` }}>
        <strong>{linkedClsLabel}</strong>:{" "}
        {issue.linkedClPublicIds?.length
          ? issue.linkedClPublicIds.map((id, index) => (
              <span key={id}>
                {index > 0 && ", "}
                <Link
                  href={`/${locale}/workspace/cls/${id}`}
                  style={{ color: "var(--mega-doc-link)" }}
                >
                  {id}
                </Link>
              </span>
            ))
          : noneLabel}
      </p>
      <p data-mega-issues="watchers" style={{ margin: `${MEGA_SPACING_TOKENS[6]} 0 0` }}>
        watchers: {issue.watcherIds.length}
      </p>
    </aside>
  );
}
