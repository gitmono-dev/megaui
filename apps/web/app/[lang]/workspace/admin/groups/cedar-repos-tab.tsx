"use client";

// megaui-only: Cedar `Repository::"<path>"` rules — visibility and the admins /
// maintainers / readers groups of each directory; the root rule `/` cannot be deleted.
import { useState } from "react";

import { getTranslation, type SupportedLocale } from "@megaui/i18n";

import styles from "../admin.module.css";
import { adminRequest } from "../components/admin-fetch";
import { groupLabel } from "./cedar-groups-tab";
import { ROOT_REPO_PATH, type CedarAclView, type CedarMutate, type CedarRepoRule } from "./cedar-types";

type RoleKey = "admins" | "maintainers" | "readers";
const ROLES: readonly RoleKey[] = ["admins", "maintainers", "readers"];
const PREFERRED: Record<RoleKey, string> = { admins: "admin", maintainers: "matainer", readers: "reader" };

function GroupSelect({
  label,
  value,
  groups,
  maintainerLabel,
  disabled,
  onChange,
}: {
  readonly label: string;
  readonly value: string;
  readonly groups: readonly string[];
  readonly maintainerLabel: string;
  readonly disabled: boolean;
  readonly onChange: (value: string) => void;
}) {
  const options = groups.includes(value) || value === "" ? groups : [value, ...groups];
  return (
    <select aria-label={label} className={styles.select} disabled={disabled} onChange={event => onChange(event.target.value)} value={value}>
      {options.map(group => <option key={group} value={group}>{groupLabel(group, maintainerLabel)}</option>)}
    </select>
  );
}

function RepoRow({
  locale,
  rule,
  groups,
  busy,
  mutate,
}: {
  readonly locale: SupportedLocale;
  readonly rule: CedarRepoRule;
  readonly groups: readonly string[];
  readonly busy: boolean;
  readonly mutate: CedarMutate;
}) {
  const text = getTranslation(locale).workspace.admin.cedar;
  const [draft, setDraft] = useState<CedarRepoRule>(rule);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const isRoot = rule.path === ROOT_REPO_PATH;

  const save = () => mutate(revision => adminRequest<CedarAclView>("PUT", "system-admin/cedar/repos", { ...draft, expectedRevision: revision }));
  const remove = () => mutate(revision => adminRequest<CedarAclView>(
    "DELETE",
    `system-admin/cedar/repos?path=${encodeURIComponent(rule.path)}&expectedRevision=${encodeURIComponent(revision)}`,
  ));

  return (
    <tr data-cedar-repo={rule.path}>
      <td><code className={styles.mono}>{rule.path}</code></td>
      <td>
        <label className={styles.checkboxRow}>
          <input
            checked={draft.isPrivate}
            data-mega-admin="cedar-repo-private"
            disabled={busy}
            onChange={event => setDraft(current => ({ ...current, isPrivate: event.target.checked }))}
            type="checkbox"
          />
          {draft.isPrivate ? text.repos.private : text.repos.public}
        </label>
      </td>
      {ROLES.map(role => (
        <td key={role}>
          <GroupSelect
            disabled={busy}
            groups={groups}
            label={`${text.repos[role]} ${rule.path}`}
            maintainerLabel={text.groups.maintainerLabel}
            onChange={value => setDraft(current => ({ ...current, [role]: value }))}
            value={draft[role]}
          />
        </td>
      ))}
      <td>
        <div className={styles.rowActions}>
          <button className={styles.btnPrimary} data-mega-admin="cedar-repo-save" disabled={busy} onClick={() => void save()} type="button">
            {text.repos.save}
          </button>
          {confirmDelete ? (
            <button className={styles.btnDanger} data-mega-admin="cedar-repo-delete-confirm" disabled={busy} onClick={() => void remove().then(() => setConfirmDelete(false))} type="button">
              {text.repos.deleteConfirm.replace("{path}", rule.path)}
            </button>
          ) : (
            <button
              className={styles.btnGhost}
              data-mega-admin="cedar-repo-delete"
              disabled={busy || isRoot}
              onClick={() => setConfirmDelete(true)}
              title={isRoot ? text.repos.rootProtected : undefined}
              type="button"
            >
              {text.repos.delete}
            </button>
          )}
        </div>
      </td>
    </tr>
  );
}

export function CedarReposTab({
  locale,
  view,
  busy,
  mutate,
}: {
  readonly locale: SupportedLocale;
  readonly view: CedarAclView;
  readonly busy: boolean;
  readonly mutate: CedarMutate;
}) {
  const text = getTranslation(locale).workspace.admin.cedar;
  const groups = view.userGroups.map(group => group.name).sort();
  const initialRole = (role: RoleKey) => (groups.includes(PREFERRED[role]) ? PREFERRED[role] : groups[0] ?? "");
  const [newRule, setNewRule] = useState<CedarRepoRule>(() => ({
    path: "",
    isPrivate: false,
    admins: initialRole("admins"),
    maintainers: initialRole("maintainers"),
    readers: initialRole("readers"),
  }));
  const repos = [...view.repos].sort((left, right) => (left.path === ROOT_REPO_PATH ? -1 : right.path === ROOT_REPO_PATH ? 1 : left.path.localeCompare(right.path)));
  const pathValid = /^\/\S*$/.test(newRule.path.trim()) && !repos.some(repo => repo.path === newRule.path.trim());

  const create = async () => {
    const created = await mutate(revision => adminRequest<CedarAclView>("PUT", "system-admin/cedar/repos", {
      ...newRule,
      path: newRule.path.trim(),
      expectedRevision: revision,
    }));
    if (created) setNewRule(current => ({ ...current, path: "" }));
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }} data-mega-admin="cedar-repos">
      <form
        aria-label={text.repos.createTitle}
        className={styles.card}
        onSubmit={event => { event.preventDefault(); if (pathValid && groups.length > 0) void create(); }}
      >
        <h3 className={styles.cardTitle}>{text.repos.createTitle}</h3>
        <div className={styles.formGrid}>
          <label className={styles.field}>
            <span className={styles.fieldLabel}>{text.repos.path}</span>
            <input
              className={styles.input}
              data-mega-admin="cedar-repo-path"
              onChange={event => setNewRule(current => ({ ...current, path: event.target.value }))}
              placeholder={text.repos.createPlaceholder}
              value={newRule.path}
            />
          </label>
          <label className={styles.checkboxRow}>
            <input
              checked={newRule.isPrivate}
              onChange={event => setNewRule(current => ({ ...current, isPrivate: event.target.checked }))}
              type="checkbox"
            />
            {text.repos.private}
          </label>
          {ROLES.map(role => (
            <label className={styles.field} key={role}>
              <span className={styles.fieldLabel}>{text.repos[role]}</span>
              <GroupSelect
                disabled={busy}
                groups={groups}
                label={text.repos[role]}
                maintainerLabel={text.groups.maintainerLabel}
                onChange={value => setNewRule(current => ({ ...current, [role]: value }))}
                value={newRule[role]}
              />
            </label>
          ))}
          <button className={styles.btnPrimary} data-mega-admin="cedar-repo-create" disabled={busy || !pathValid || groups.length === 0} type="submit">
            {text.repos.create}
          </button>
        </div>
      </form>
      {repos.length === 0 ? <p className={styles.empty}>{text.repos.empty}</p> : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">{text.repos.path}</th>
                <th scope="col">{text.repos.visibility}</th>
                <th scope="col">{text.repos.admins}</th>
                <th scope="col">{text.repos.maintainers}</th>
                <th scope="col">{text.repos.readers}</th>
                <th scope="col" />
              </tr>
            </thead>
            <tbody>
              {repos.map(rule => (
                <RepoRow busy={busy} groups={groups} key={`${rule.path}@${view.revision}`} locale={locale} mutate={mutate} rule={rule} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
