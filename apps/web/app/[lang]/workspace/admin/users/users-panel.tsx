"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

import { getTranslation, type SupportedLocale } from "@megaui/i18n";
import styles from "../admin.module.css";

interface UserRow {
  id: string;
  name: string;
  email: string;
  role: string | null;
  banned: boolean | null;
}

export function UsersPanel({ locale }: { readonly locale: SupportedLocale }) {
  const t = getTranslation(locale);
  const labels = t.workspace.admin.users;
  const [users, setUsers] = useState<readonly UserRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteMessage, setInviteMessage] = useState<string | null>(null);
  const [after, _setAfter] = useState<string | null>(null);

  const load = useCallback(async () => {
    const query = after ? `?after=${encodeURIComponent(after)}` : "";
    const response = await fetch(`/api/mega/system-admin/users${query}`, { cache: "no-store" });
    if (!response.ok) {
      setError(String(response.status));
      return;
    }
    const payload = await response.json() as { data: { users: readonly UserRow[] } };
    setUsers(payload.data.users);
    setError(null);
  }, [after]);

  useEffect(() => { void load(); }, [load]);

  const mutate = async (userId: string, kind: "role" | "ban", body: Record<string, unknown>) => {
    setInviteMessage(null);
    const response = await fetch(`/api/mega/system-admin/users/${userId}/${kind}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      setError(String(response.status));
      return;
    }
    await load();
  };

  const sendAdminInvite = async (email: string) => {
    const trimmed = email.trim();
    if (!trimmed) return;
    setInviteBusy(true);
    setError(null);
    setInviteMessage(null);
    try {
      const response = await fetch("/api/mega/system-admin/admins/invite", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: trimmed }),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => null) as { error?: { message?: string } } | null;
        setError(payload?.error?.message ?? `${labels.inviteError} (${response.status})`);
        return;
      }
      setInviteEmail("");
      setInviteMessage(labels.inviteSent.replace("{email}", trimmed));
    } finally {
      setInviteBusy(false);
    }
  };

  const handleInviteSubmit = (event: FormEvent) => {
    event.preventDefault();
    void sendAdminInvite(inviteEmail);
  };

  return (
    <main className={styles.pageMain} data-mega-admin="users">
      <header className={styles.pageHeader}>
        <h1 className={styles.pageTitle}>{labels.title}</h1>
      </header>

      <section aria-label={labels.inviteTitle} className={styles.card}>
        <div>
          <h2 className={styles.cardTitle}>{labels.inviteTitle}</h2>
          <p className={styles.cardDesc}>{labels.inviteDescription}</p>
        </div>
        <form
          data-mega-admin="invite-form"
          onSubmit={handleInviteSubmit}
          style={{ alignItems: "center", display: "flex", flexWrap: "wrap", gap: 8 }}
        >
          <input
            aria-label={labels.inviteTitle}
            className={styles.input}
            data-mega-admin="invite-email"
            onChange={(event) => setInviteEmail(event.target.value)}
            placeholder={labels.invitePlaceholder}
            required
            style={{ minWidth: 260 }}
            type="email"
            value={inviteEmail}
          />
          <button
            className={styles.btnPrimary}
            data-mega-admin="invite-submit"
            disabled={inviteBusy || !inviteEmail.trim()}
            type="submit"
          >
            {inviteBusy ? labels.inviteSending : labels.inviteSubmit}
          </button>
        </form>
        {inviteMessage ? (
          <p className={styles.alertSuccess} data-mega-admin="invite-sent" role="status">
            {inviteMessage}
          </p>
        ) : null}
      </section>

      {error ? <p className={styles.alertError} role="alert">{labels.errorPrefix}: {error}</p> : null}

      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <tbody>
            {users.map(user => (
              <tr key={user.id} data-user-id={user.id}>
                <td>{user.name}</td>
                <td className={styles.mono}>{user.email}</td>
                <td><span className={`${styles.badge} ${user.role === "system_admin" ? styles.badgeAccent : ""}`}>{user.role}</span></td>
                <td><span className={styles.badge}>{user.banned ? labels.banned : labels.active}</span></td>
                <td>
                  <div className={styles.rowActions}>
                    {user.role === "system_admin" ? (
                      <button
                        className={styles.btnGhost}
                        type="button"
                        onClick={() => void mutate(user.id, "role", {
                          role: "user",
                          operationId: crypto.randomUUID(),
                        })}
                      >
                        {labels.revoke}
                      </button>
                    ) : (
                      <button
                        className={styles.btnGhost}
                        disabled={inviteBusy}
                        type="button"
                        onClick={() => void sendAdminInvite(user.email)}
                      >
                        {labels.inviteButton}
                      </button>
                    )}
                    <button
                      className={user.banned ? styles.btnGhost : styles.btnDanger}
                      type="button"
                      onClick={() => void mutate(user.id, "ban", {
                        banned: !user.banned,
                        operationId: crypto.randomUUID(),
                      })}
                    >
                      {user.banned ? labels.unban : labels.ban}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}
