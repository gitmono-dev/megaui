"use client";

import { useCallback, useEffect, useState } from "react";

import { getTranslation, type SupportedLocale } from "@megaui/i18n";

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
  const [after, setAfter] = useState<string | null>(null);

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

  return (
    <main>
      <h1>{labels.title}</h1>
      {error ? <p role="alert">{labels.errorPrefix}: {error}</p> : null}
      <table>
        <tbody>
          {users.map(user => (
            <tr key={user.id} data-user-id={user.id}>
              <td>{user.name}</td>
              <td>{user.role}</td>
              <td>{user.banned ? labels.banned : labels.active}</td>
              <td>
                <button type="button" onClick={() => void mutate(user.id, "role", {
                  role: user.role === "system_admin" ? "user" : "system_admin",
                  operationId: crypto.randomUUID(),
                })}>
                  {user.role === "system_admin" ? labels.revoke : labels.grant}
                </button>
                <button type="button" onClick={() => void mutate(user.id, "ban", {
                  banned: !user.banned,
                  operationId: crypto.randomUUID(),
                })}>
                  {user.banned ? labels.unban : labels.ban}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
