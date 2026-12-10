"use client";

// megaui-only: Cedar ACL management. Every change carries the revision it was made
// against (`expectedRevision`), so a concurrent edit surfaces as Mega2's 409 instead of
// being overwritten; the panel then offers to reload.
import { useState } from "react";

import { getTranslation, type SupportedLocale } from "@megaui/i18n";

import styles from "../admin.module.css";
import { adminRequest, messageOf } from "../components/admin-fetch";
import { CedarGroupsTab } from "./cedar-groups-tab";
import { CedarReposTab } from "./cedar-repos-tab";
import type { CedarAclView, CedarMutate } from "./cedar-types";

type Tab = "groups" | "repos";

export function CedarAclPanel({
  locale,
  initial,
}: {
  readonly locale: SupportedLocale;
  readonly initial: CedarAclView;
}) {
  const text = getTranslation(locale).workspace.admin.cedar;
  const [view, setView] = useState<CedarAclView>(initial);
  const [tab, setTab] = useState<Tab>("groups");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const reload = async () => {
    setBusy(true);
    setError(null);
    try {
      setView(await adminRequest<CedarAclView>("GET", "system-admin/cedar"));
    } catch (reason) {
      setError(`${text.loadError} ${messageOf(reason)}`);
    } finally {
      setBusy(false);
    }
  };

  const mutate: CedarMutate = async (change) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      setView(await change(view.revision));
      setNotice(text.saved);
      return true;
    } catch (reason) {
      setError(`${text.errorPrefix}: ${messageOf(reason)}`);
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className={styles.pageMain} data-mega-admin="groups">
      <header className={styles.pageHeader}>
        <h1 className={styles.pageTitle}>{text.title}</h1>
        <p className={styles.pageSubtitle}>{text.description}</p>
      </header>
      <div className={styles.statusBar} data-mega-admin="cedar-status" data-enforcement={view.enforcement}>
        <span>
          {text.enforcementLabel}:{" "}
          <span className={`${styles.badge} ${view.enforcement === "enforce" ? styles.badgeAccent : ""}`} data-mega-admin="cedar-enforcement">
            {text.enforcement[view.enforcement]}
          </span>
        </span>
        <span>
          {text.revisionLabel}: <code className={styles.mono} data-mega-admin="cedar-revision">{view.revision.slice(0, 12)}</code>
        </span>
      </div>
      {view.dirty ? <p className={styles.alertWarn} data-mega-admin="cedar-dirty" role="status">{text.dirty}</p> : null}
      {error ? (
        <div className={styles.rowActions}>
          <p className={styles.alertError} role="alert">{error}</p>
          <button className={styles.btnGhost} disabled={busy} onClick={() => void reload()} type="button">{text.retry}</button>
        </div>
      ) : null}
      {notice ? <p className={styles.alertSuccess} role="status">{notice}</p> : null}
      <div aria-label={text.title} className={styles.tabBar} role="tablist">
        {(["groups", "repos"] as const).map(key => (
          <button
            aria-selected={tab === key}
            className={styles.tabBtn}
            data-mega-admin={`cedar-tab-${key}`}
            key={key}
            onClick={() => setTab(key)}
            role="tab"
            type="button"
          >
            {text.tabs[key]}
          </button>
        ))}
      </div>
      <div role="tabpanel">
        {tab === "groups"
          ? <CedarGroupsTab busy={busy} locale={locale} mutate={mutate} view={view} />
          : <CedarReposTab busy={busy} locale={locale} mutate={mutate} view={view} />}
      </div>
    </main>
  );
}
