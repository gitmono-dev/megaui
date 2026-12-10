"use client";

// megaui-only: Mega2 root admins (Cedar `Repository::"/"` admins) with the local user each
// principal belongs to; add through the user picker, remove with the last admin guarded.
import { useState } from "react";

import { getTranslation, type SupportedLocale } from "@megaui/i18n";

import styles from "../admin.module.css";
import { adminRequest, messageOf, seg } from "../components/admin-fetch";
import { UserPicker, type PickerUser } from "../components/user-picker";

export interface CodeAdminEntry {
  readonly principal: string;
  readonly userId: string | null;
  readonly displayName: string | null;
  readonly email: string | null;
}

export interface CodeAdminsData {
  readonly admins: readonly string[];
  readonly adminEntries: readonly CodeAdminEntry[];
}

export function CodeAdminsPanel({
  locale,
  initial,
}: {
  readonly locale: SupportedLocale;
  readonly initial: CodeAdminsData;
}) {
  const text = getTranslation(locale).workspace.admin.codeAdmins;
  const [data, setData] = useState<CodeAdminsData>(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const lastAdmin = data.admins.length <= 1;

  const run = async (change: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await change();
      setData(await adminRequest<CodeAdminsData>("GET", "system-admin/code-admins"));
    } catch (reason) {
      setError(`${text.errorPrefix}: ${messageOf(reason)}`);
    } finally {
      setBusy(false);
      setConfirming(null);
    }
  };

  const add = (user: PickerUser) => run(() => adminRequest("POST", "system-admin/cedar/root-admins", { userId: user.id }));
  const remove = (principal: string) => run(() => adminRequest("DELETE", `system-admin/cedar/root-admins/${seg(principal)}`));

  return (
    <main className={styles.pageMain} data-mega-admin="code-admins">
      <header className={styles.pageHeader}>
        <h1 className={styles.pageTitle}>{text.title}</h1>
        <p className={styles.pageSubtitle}>{text.description}</p>
      </header>
      {error ? <p className={styles.alertError} role="alert">{error}</p> : null}
      <section aria-label={text.add} className={styles.card}>
        <UserPicker
          disabled={busy}
          excludePrincipals={data.admins}
          label={text.add}
          locale={locale}
          onSelect={user => void add(user)}
        />
      </section>
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">{text.colUser}</th>
              <th scope="col">{text.colEmail}</th>
              <th scope="col">{text.colPrincipal}</th>
              <th scope="col">{text.colActions}</th>
            </tr>
          </thead>
          <tbody>
            {data.adminEntries.length === 0 ? <tr><td className={styles.muted} colSpan={4}>{text.empty}</td></tr> : null}
            {data.adminEntries.map(entry => {
              const name = entry.displayName ?? entry.principal;
              return (
                <tr data-principal={entry.principal} key={entry.principal}>
                  <td>{entry.displayName ?? <span className={styles.muted}>{text.unknownUser}</span>}</td>
                  <td className={styles.mono}>{entry.email ?? ""}</td>
                  <td><code className={`${styles.badge} ${styles.mono}`}>{entry.principal}</code></td>
                  <td>
                    <div className={styles.rowActions}>
                      {confirming === entry.principal ? (
                        <>
                          <span>{text.removeConfirm.replace("{name}", name)}</span>
                          <button className={styles.btnDanger} data-mega-admin="root-admin-remove-confirm" disabled={busy} onClick={() => void remove(entry.principal)} type="button">
                            {text.remove}
                          </button>
                        </>
                      ) : (
                        <button
                          className={styles.btnGhost}
                          data-mega-admin="root-admin-remove"
                          disabled={busy || lastAdmin}
                          onClick={() => setConfirming(entry.principal)}
                          title={lastAdmin ? text.lastAdminHint : undefined}
                          type="button"
                        >
                          {text.remove}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {lastAdmin ? <p className={styles.muted}>{text.lastAdminHint}</p> : null}
    </main>
  );
}
