"use client";

// megaui-only: Cedar `UserGroup`s — parents, members (via the user picker) and
// create/delete. Mega2 refuses (409) to delete a group a repository or another group
// still references; that refusal and its detail reach the panel's error line.
import { useState } from "react";

import { getTranslation, type SupportedLocale } from "@megaui/i18n";

import styles from "../admin.module.css";
import { adminRequest, seg } from "../components/admin-fetch";
import { UserPicker } from "../components/user-picker";
import type { CedarAclView, CedarMutate, CedarResolvedUser } from "./cedar-types";

const MAINTAINER_GROUP = "matainer";
const GROUP_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

export function groupLabel(name: string, maintainerLabel: string): string {
  return name === MAINTAINER_GROUP ? maintainerLabel : name;
}

function membersOf(view: CedarAclView, group: string): string[] {
  return view.users.filter(user => user.groups.includes(group)).map(user => user.username).sort();
}

function GroupCard({
  locale,
  view,
  name,
  parents,
  resolved,
  busy,
  mutate,
}: {
  readonly locale: SupportedLocale;
  readonly view: CedarAclView;
  readonly name: string;
  readonly parents: readonly string[];
  readonly resolved: ReadonlyMap<string, CedarResolvedUser>;
  readonly busy: boolean;
  readonly mutate: CedarMutate;
}) {
  const text = getTranslation(locale).workspace.admin.cedar;
  const [draftParents, setDraftParents] = useState<readonly string[]>(parents);
  const [draftMembers, setDraftMembers] = useState<readonly string[]>(() => membersOf(view, name));
  const [confirmDelete, setConfirmDelete] = useState(false);
  const otherGroups = view.userGroups.map(group => group.name).filter(group => group !== name);
  const label = groupLabel(name, text.groups.maintainerLabel);

  const save = () => mutate(revision => adminRequest<CedarAclView>("PUT", `system-admin/cedar/groups/${seg(name)}`, {
    parents: draftParents,
    members: draftMembers,
    expectedRevision: revision,
  }));
  const remove = () => mutate(revision => adminRequest<CedarAclView>(
    "DELETE",
    `system-admin/cedar/groups/${seg(name)}?expectedRevision=${encodeURIComponent(revision)}`,
  ));

  return (
    <section aria-label={label} className={styles.card} data-cedar-group={name}>
      <div className={styles.cardHeader}>
        <h3 className={styles.cardTitle}>{label}</h3>
        <div className={styles.rowActions}>
          <button className={styles.btnPrimary} data-mega-admin="cedar-group-save" disabled={busy} onClick={() => void save()} type="button">
            {text.groups.save}
          </button>
          {confirmDelete ? (
            <>
              <span>{text.groups.deleteConfirm.replace("{name}", label)}</span>
              <button className={styles.btnDanger} data-mega-admin="cedar-group-delete-confirm" disabled={busy} onClick={() => void remove().then(() => setConfirmDelete(false))} type="button">
                {text.groups.delete}
              </button>
            </>
          ) : (
            <button className={styles.btnGhost} data-mega-admin="cedar-group-delete" disabled={busy} onClick={() => setConfirmDelete(true)} type="button">
              {text.groups.delete}
            </button>
          )}
        </div>
      </div>
      <fieldset style={{ border: 0, margin: 0, padding: 0 }}>
        <legend className={styles.fieldLabel}>{text.groups.parents}</legend>
        {otherGroups.length === 0 ? <span className={styles.muted}>{text.groups.noParents}</span> : null}
        {otherGroups.map(group => (
          <label className={styles.checkboxRow} key={group} style={{ marginRight: 12 }}>
            <input
              checked={draftParents.includes(group)}
              disabled={busy}
              onChange={event => setDraftParents(current => event.target.checked
                ? [...current, group]
                : current.filter(parent => parent !== group))}
              type="checkbox"
            />
            {groupLabel(group, text.groups.maintainerLabel)}
          </label>
        ))}
      </fieldset>
      <div>
        <span className={styles.fieldLabel}>{text.groups.members}</span>
        {draftMembers.length === 0 ? <p className={styles.muted}>{text.groups.noMembers}</p> : (
          <ul className={styles.chipList} data-mega-admin="cedar-group-members">
            {draftMembers.map(member => {
              const user = resolved.get(member);
              const shown = user?.displayName ? `${user.displayName} (${member})` : member;
              return (
                <li className={styles.chip} key={member} title={user?.email ?? undefined}>
                  <span>{shown}</span>
                  <button
                    aria-label={text.groups.removeMember.replace("{name}", shown)}
                    disabled={busy}
                    onClick={() => setDraftMembers(current => current.filter(entry => entry !== member))}
                    type="button"
                  >
                    ×
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <UserPicker
        disabled={busy}
        excludePrincipals={draftMembers}
        locale={locale}
        onSelect={user => {
          const principal = user.mega2Principal;
          if (principal) setDraftMembers(current => current.includes(principal) ? current : [...current, principal].sort());
        }}
      />
    </section>
  );
}

export function CedarGroupsTab({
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
  const [newName, setNewName] = useState("");
  const resolved = new Map(view.resolvedUsers.map(user => [user.principal, user]));
  const groups = [...view.userGroups].sort((left, right) => left.name.localeCompare(right.name));
  const nameValid = GROUP_NAME.test(newName.trim()) && !groups.some(group => group.name === newName.trim());

  const create = async () => {
    const name = newName.trim();
    const created = await mutate(revision => adminRequest<CedarAclView>("PUT", `system-admin/cedar/groups/${seg(name)}`, {
      parents: [],
      members: [],
      expectedRevision: revision,
    }));
    if (created) setNewName("");
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }} data-mega-admin="cedar-groups">
      <form
        aria-label={text.groups.createTitle}
        className={styles.card}
        onSubmit={event => { event.preventDefault(); if (nameValid) void create(); }}
      >
        <h3 className={styles.cardTitle}>{text.groups.createTitle}</h3>
        <div className={styles.formGrid}>
          <label className={styles.field}>
            <span className={styles.fieldLabel}>{text.groups.createName}</span>
            <input
              className={styles.input}
              data-mega-admin="cedar-group-name"
              onChange={event => setNewName(event.target.value)}
              placeholder={text.groups.createPlaceholder}
              value={newName}
            />
          </label>
          <button className={styles.btnPrimary} data-mega-admin="cedar-group-create" disabled={busy || !nameValid} type="submit">
            {text.groups.create}
          </button>
        </div>
      </form>
      {groups.length === 0 ? <p className={styles.empty}>{text.groups.empty}</p> : null}
      {groups.map(group => (
        <GroupCard
          busy={busy}
          // A new revision re-seeds every card's draft from the ACL Mega2 now holds.
          key={`${group.name}@${view.revision}`}
          locale={locale}
          mutate={mutate}
          name={group.name}
          parents={group.parents}
          resolved={resolved}
          view={view}
        />
      ))}
    </div>
  );
}
