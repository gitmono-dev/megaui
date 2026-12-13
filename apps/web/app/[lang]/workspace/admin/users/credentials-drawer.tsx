"use client";

// megaui-only: a system code admin reviews and revokes one user's Mega2 credentials
// (personal access tokens + SSH keys). The user is addressed by local ID; the BFF
// resolves their Mega2 principal and audits every revocation.
import { useCallback, useEffect, useState } from "react";

import { getTranslation, type SupportedLocale } from "@megaui/i18n";

import styles from "../admin.module.css";
import { adminRequest, messageOf, seg } from "../components/admin-fetch";

interface AdminToken {
  readonly id: number;
  readonly maskedToken: string;
  readonly createdAt: string;
  readonly expiresAt: string | null;
}

interface AdminSshKey {
  readonly id: number;
  readonly title: string;
  readonly fingerprint: string;
  readonly createdAt: string;
}

interface Credentials {
  readonly personal?: boolean;
  readonly principal: string;
  readonly tokens: readonly AdminToken[];
  readonly sshKeys: readonly AdminSshKey[];
}

function formatDate(value: string, locale: SupportedLocale): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(date);
}

export function CredentialsDrawer({
  locale,
  user,
  onClose,
}: {
  readonly locale: SupportedLocale;
  readonly user: { readonly id: string; readonly name: string };
  readonly onClose: () => void;
}) {
  const labels = getTranslation(locale).workspace.admin.users;
  const [credentials, setCredentials] = useState<Credentials | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmAll, setConfirmAll] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      setCredentials(await adminRequest<Credentials>("GET", `system-admin/users/${seg(user.id)}/credentials`));
    } catch (reason) {
      setCredentials(null);
      setError(`${labels.credentialsError} ${messageOf(reason)}`);
    }
  }, [labels.credentialsError, user.id]);

  useEffect(() => { void load(); }, [load]);

  const run = async (action: () => Promise<string | null>) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      setNotice(await action());
      await load();
    } catch (reason) {
      setError(`${labels.errorPrefix}: ${messageOf(reason)}`);
    } finally {
      setBusy(false);
    }
  };

  const revoke = (kind: "tokens" | "ssh", id: number) => run(async () => {
    await adminRequest("DELETE", `system-admin/users/${seg(user.id)}/${kind}/${id}`);
    return labels.credentialsRevoked;
  });

  const revokeAll = () => run(async () => {
    setConfirmAll(false);
    const result = await adminRequest<{ revokedTokens: number; revokedSshKeys: number }>(
      "POST",
      `system-admin/users/${seg(user.id)}/credentials/revoke-all`,
      {},
    );
    return labels.credentialsRevokeAllDone
      .replace("{tokens}", String(result.revokedTokens))
      .replace("{keys}", String(result.revokedSshKeys));
  });

  const title = labels.credentialsTitle.replace("{name}", user.name);
  return (
    <section aria-label={title} className={styles.drawer} data-mega-admin="credentials-drawer" data-user-id={user.id}>
      <div className={styles.cardHeader}>
        <div>
          <h2 className={styles.cardTitle}>{title}</h2>
          {credentials ? <p className={`${styles.mono} ${styles.muted}`}>{credentials.principal}</p> : null}
        </div>
        <button className={styles.btnGhost} onClick={onClose} type="button">{labels.credentialsClose}</button>
      </div>
      {error ? <p className={styles.alertError} role="alert">{error}</p> : null}
      {notice ? <p className={styles.alertSuccess} role="status">{notice}</p> : null}
      {!credentials && !error ? <p aria-busy="true" className={styles.muted}>{labels.credentialsLoading}</p> : null}
      {credentials ? (
        <>
          <h3 className={styles.fieldLabel}>{labels.credentialsTokens}</h3>
          {credentials.tokens.length === 0 ? <p className={styles.muted}>{labels.credentialsTokensEmpty}</p> : (
            <ul className={styles.list} data-mega-admin="credentials-tokens">
              {credentials.tokens.map(token => (
                <li key={token.id} data-token-id={token.id}>
                  <code className={styles.mono}>{token.maskedToken}</code>{" "}
                  <span className={styles.muted}>
                    {labels.credentialsCreated.replace("{date}", formatDate(token.createdAt, locale))}
                    {" · "}
                    {token.expiresAt
                      ? labels.credentialsExpires.replace("{date}", formatDate(token.expiresAt, locale))
                      : labels.credentialsNeverExpires}
                  </span>{" "}
                  <button className={styles.btnGhost} disabled={busy} onClick={() => void revoke("tokens", token.id)} type="button">
                    {labels.credentialsRevoke}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <h3 className={styles.fieldLabel}>{labels.credentialsSsh}</h3>
          {credentials.sshKeys.length === 0 ? <p className={styles.muted}>{labels.credentialsSshEmpty}</p> : (
            <ul className={styles.list} data-mega-admin="credentials-ssh">
              {credentials.sshKeys.map(key => (
                <li key={key.id} data-key-id={key.id}>
                  <strong>{key.title}</strong>{" "}
                  <code className={`${styles.mono} ${styles.muted}`}>{key.fingerprint}</code>{" "}
                  <span className={styles.muted}>{labels.credentialsCreated.replace("{date}", formatDate(key.createdAt, locale))}</span>{" "}
                  <button className={styles.btnGhost} disabled={busy} onClick={() => void revoke("ssh", key.id)} type="button">
                    {labels.credentialsRevoke}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {!credentials.personal && <div className={styles.rowActions}>
            {confirmAll ? (
              <>
                <span>{labels.credentialsRevokeAllConfirm.replace("{name}", user.name)}</span>
                <button className={styles.btnDanger} data-mega-admin="credentials-revoke-all-confirm" disabled={busy} onClick={() => void revokeAll()} type="button">
                  {labels.credentialsRevokeAll}
                </button>
                <button className={styles.btnGhost} onClick={() => setConfirmAll(false)} type="button">{labels.credentialsClose}</button>
              </>
            ) : (
              <button
                className={styles.btnDanger}
                data-mega-admin="credentials-revoke-all"
                disabled={busy || (credentials.tokens.length === 0 && credentials.sshKeys.length === 0)}
                onClick={() => setConfirmAll(true)}
                type="button"
              >
                {labels.credentialsRevokeAll}
              </button>
            )}
          </div>}
        </>
      ) : null}
    </section>
  );
}
