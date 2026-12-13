"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

import { getTranslation, type SupportedLocale } from "@megaui/i18n";
import styles from "../admin.module.css";
import { CredentialsDrawer } from "./credentials-drawer";

interface UserRow {
  id: string;
  name: string;
  email: string;
  role: string | null;
  banned: boolean | null;
  feishuBound: boolean;
  mega2Principal: string | null;
}

const PAGE_SIZE = 50;

/** The principal badge with a one-click copy button. */
function PrincipalCell({ locale, user }: { readonly locale: SupportedLocale; readonly user: UserRow }) {
  const labels = getTranslation(locale).workspace.admin.users;
  const [copied, setCopied] = useState(false);
  if (!user.mega2Principal) return <span className={styles.muted}>{labels.principalNone}</span>;
  const principal = user.mega2Principal;
  return (
    <span style={{ alignItems: "center", display: "inline-flex", flexWrap: "wrap", gap: 6 }}>
      <code className={`${styles.badge} ${styles.mono}`} data-mega-admin="principal">{principal}</code>
      {user.feishuBound ? <span className={`${styles.badge} ${styles.badgeAccent}`}>{labels.feishuBound}</span> : null}
      <button
        aria-label={labels.copyPrincipal.replace("{principal}", principal)}
        className={styles.btnGhost}
        data-mega-admin="principal-copy"
        onClick={() => {
          void navigator.clipboard?.writeText(principal).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }, () => undefined);
        }}
        type="button"
      >
        {copied ? labels.copied : "⧉"}
      </button>
    </span>
  );
}

export function UsersPanel({ locale, viewerId, canAdmin }: { readonly locale: SupportedLocale; viewerId: string; canAdmin: boolean }) {
  const t = getTranslation(locale);
  const labels = t.workspace.admin.users;
  const [users, setUsers] = useState<readonly UserRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteMessage, setInviteMessage] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState("");
  const [query, setQuery] = useState("");
  // Cursor stack: the `after` of every page visited so far; the last one is the current page.
  const [cursors, setCursors] = useState<readonly (string | null)[]>([null]);
  const [nextAfter, setNextAfter] = useState<string | null>(null);
  const [credentialsUser, setCredentialsUser] = useState<{ id: string; name: string } | null>(null);
  const after = cursors.at(-1) ?? null;

  const load = useCallback(async () => {
    const params = new URLSearchParams({ limit: String(PAGE_SIZE) });
    if (after) params.set("after", after);
    if (query) params.set("q", query);
    const response = await fetch(`/api/mega/system-admin/users?${params.toString()}`, { cache: "no-store" });
    if (!response.ok) {
      setError(String(response.status));
      return;
    }
    const payload = await response.json() as { data: { users: readonly UserRow[]; nextAfter: string | null } };
    setUsers(payload.data.users);
    setNextAfter(payload.data.nextAfter);
    setError(null);
  }, [after, query]);

  useEffect(() => { void load(); }, [load]);

  const applySearch = (value: string) => {
    setQuery(value.trim());
    setCursors([null]);
  };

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

      <form
        aria-label={labels.searchLabel}
        data-mega-admin="users-search"
        onSubmit={(event) => { event.preventDefault(); applySearch(searchInput); }}
        role="search"
        style={{ alignItems: "center", display: "flex", flexWrap: "wrap", gap: 8 }}
      >
        <input
          aria-label={labels.searchLabel}
          className={styles.input}
          data-mega-admin="users-search-input"
          onChange={(event) => setSearchInput(event.target.value)}
          placeholder={labels.searchPlaceholder}
          style={{ minWidth: 300 }}
          type="search"
          value={searchInput}
        />
        <button className={styles.btnPrimary} type="submit">{labels.searchSubmit}</button>
        {query ? (
          <button className={styles.btnGhost} onClick={() => { setSearchInput(""); applySearch(""); }} type="button">
            {labels.searchClear}
          </button>
        ) : null}
      </form>

      {error ? <p className={styles.alertError} role="alert">{labels.errorPrefix}: {error}</p> : null}

      {!canAdmin ? <p className={styles.muted}>{labels.credentialsPermission}</p> : null}
      {credentialsUser ? (
        <CredentialsDrawer key={credentialsUser.id} locale={locale} onClose={() => setCredentialsUser(null)} user={credentialsUser} />
      ) : null}

      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">{labels.colName}</th>
              <th scope="col">{labels.colEmail}</th>
              <th scope="col">{labels.colPrincipal}</th>
              <th scope="col">{labels.colRole}</th>
              <th scope="col">{labels.colStatus}</th>
              <th scope="col">{labels.colActions}</th>
            </tr>
          </thead>
          <tbody>
            {users.length === 0 ? (
              <tr><td className={styles.muted} colSpan={6}>{labels.empty}</td></tr>
            ) : null}
            {users.map(user => (
              <tr key={user.id} data-user-id={user.id}>
                <td>{user.name}</td>
                <td className={styles.mono}>{user.email}</td>
                <td><PrincipalCell locale={locale} user={user} /></td>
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
                      className={styles.btnGhost}
                      data-mega-admin="credentials-open"
                      disabled={!user.mega2Principal || (!canAdmin && user.id !== viewerId)}
                      title={!canAdmin && user.id !== viewerId ? labels.credentialsPermission : undefined}
                      onClick={() => setCredentialsUser({ id: user.id, name: user.name })}
                      type="button"
                    >
                      {labels.credentialsManage}
                    </button>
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

      <nav aria-label={labels.title} className={styles.rowActions} data-mega-admin="users-pagination">
        <button
          className={styles.btnGhost}
          disabled={cursors.length <= 1}
          onClick={() => setCursors(stack => stack.slice(0, -1))}
          type="button"
        >
          {labels.previousPage}
        </button>
        <button
          className={styles.btnGhost}
          data-mega-admin="users-next-page"
          disabled={!nextAfter}
          onClick={() => { if (nextAfter) setCursors(stack => [...stack, nextAfter]); }}
          type="button"
        >
          {labels.nextPage}
        </button>
      </nav>
    </main>
  );
}
