"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { getTranslation, type SupportedLocale } from "@megaui/i18n";

import { BotTokenOnceDialog } from "./bot-token-once-dialog";

export interface AdminBotTokenRow {
  id: string;
  botId: string;
  label: string | null;
  tokenPrefix: string;
  createdBy: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export const ALL_BOT_SCOPES = [
  "code:read",
  "cl:read",
  "cl:collab_write",
  "traces:read",
  "docs:write",
  "channels:write",
] as const;

export type AdminBotScope = (typeof ALL_BOT_SCOPES)[number];

export interface AdminBotRow {
  id: string;
  slug: string;
  displayName: string;
  description: string | null;
  status: "active" | "disabled";
  allowedScopes: AdminBotScope[];
  allowedPathPrefixes: string[];
  createdBy: string;
  disabledAt: string | null;
  createdAt: string;
  updatedAt: string;
}

function parsePrefixesInput(raw: string): string[] {
  return raw
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export function BotsPanel({ locale }: { readonly locale: SupportedLocale }) {
  const t = getTranslation(locale);
  const labels = t.workspace.admin.bots;

  const [bots, setBots] = useState<readonly AdminBotRow[]>([]);
  const [forbidden, setForbidden] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Create form state
  const [slug, setSlug] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [description, setDescription] = useState("");
  const [selectedScopes, setSelectedScopes] = useState<AdminBotScope[]>(["code:read"]);
  const [prefixesInput, setPrefixesInput] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Edit form state
  const [editingBotId, setEditingBotId] = useState<string | null>(null);
  const [editDisplayName, setEditDisplayName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editScopes, setEditScopes] = useState<AdminBotScope[]>([]);
  const [editPrefixesInput, setEditPrefixesInput] = useState("");

  // Deactivate confirmation state
  const [confirmingDeactivateId, setConfirmingDeactivateId] = useState<string | null>(null);

  // Token management state (BOT-34) — plaintext kept only in local component memory
  const [expandedTokensBotId, setExpandedTokensBotId] = useState<string | null>(null);
  const [tokensByBot, setTokensByBot] = useState<Record<string, readonly AdminBotTokenRow[]>>({});
  const [newTokenLabel, setNewTokenLabel] = useState("");
  const [confirmingRevokeTokenId, setConfirmingRevokeTokenId] = useState<string | null>(null);
  const [oneTimePlaintextToken, setOneTimePlaintextToken] = useState<string | null>(null);

  const clearOneTimeToken = useCallback(() => {
    setOneTimePlaintextToken(null);
  }, []);

  const loadTokens = useCallback(async (botId: string) => {
    const response = await fetch(`/api/mega/system-admin/bots/${botId}/tokens`, {
      cache: "no-store",
    });
    if (!response.ok) {
      setError(`${labels.errorPrefix}: ${response.status}`);
      return;
    }
    const payload = (await response.json()) as {
      data: { tokens: readonly AdminBotTokenRow[] };
    };
    setTokensByBot((prev) => ({ ...prev, [botId]: payload.data.tokens }));
  }, [labels.errorPrefix]);

  const toggleTokensPanel = async (botId: string) => {
    if (expandedTokensBotId === botId) {
      setExpandedTokensBotId(null);
      return;
    }
    setExpandedTokensBotId(botId);
    setConfirmingRevokeTokenId(null);
    setNewTokenLabel("");
    await loadTokens(botId);
  };

  const handleIssueToken = async (botId: string) => {
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch(`/api/mega/system-admin/bots/${botId}/tokens`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          label: newTokenLabel.trim() ? newTokenLabel.trim() : null,
        }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setError(body?.error?.message ?? `${labels.errorPrefix}: ${response.status}`);
        return;
      }
      const payload = (await response.json()) as {
        data: { token: AdminBotTokenRow; plaintextToken: string };
      };
      setNewTokenLabel("");
      setOneTimePlaintextToken(payload.data.plaintextToken);
      await loadTokens(botId);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevokeToken = async (botId: string, tokenId: string) => {
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/mega/system-admin/bots/${botId}/tokens/${tokenId}/revoke`,
        { method: "POST" },
      );
      if (!response.ok) {
        setError(`${labels.errorPrefix}: ${response.status}`);
        return;
      }
      setConfirmingRevokeTokenId(null);
      await loadTokens(botId);
    } finally {
      setSubmitting(false);
    }
  };

  const loadBots = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/mega/system-admin/bots", {
        cache: "no-store",
      });
      if (response.status === 401 || response.status === 403) {
        setForbidden(true);
        setBots([]);
        setError(null);
        return;
      }
      if (!response.ok) {
        setError(`${labels.errorPrefix}: ${response.status}`);
        return;
      }
      const payload = (await response.json()) as { data: { bots: readonly AdminBotRow[] } };
      setForbidden(false);
      setBots(payload.data.bots);
      setError(null);
    } finally {
      setLoading(false);
    }
  }, [labels.errorPrefix]);

  useEffect(() => {
    void loadBots();
  }, [loadBots]);

  const toggleScope = (
    list: readonly AdminBotScope[],
    setter: (next: AdminBotScope[]) => void,
    scope: AdminBotScope,
  ) => {
    if (list.includes(scope)) {
      setter(list.filter((s) => s !== scope));
    } else {
      setter([...list, scope]);
    }
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch("/api/mega/system-admin/bots", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          slug: slug.trim(),
          displayName: displayName.trim(),
          description: description.trim() ? description.trim() : null,
          allowedScopes: selectedScopes,
          allowedPathPrefixes: parsePrefixesInput(prefixesInput),
        }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: { message?: string; code?: string };
        } | null;
        setError(
          body?.error?.message ??
            `${labels.errorPrefix}: ${response.status}`,
        );
        return;
      }
      setSlug("");
      setDisplayName("");
      setDescription("");
      setSelectedScopes(["code:read"]);
      setPrefixesInput("");
      await loadBots();
    } finally {
      setSubmitting(false);
    }
  };

  const startEdit = (bot: AdminBotRow) => {
    setEditingBotId(bot.id);
    setEditDisplayName(bot.displayName);
    setEditDescription(bot.description ?? "");
    setEditScopes([...bot.allowedScopes]);
    setEditPrefixesInput(bot.allowedPathPrefixes.join(", "));
    setConfirmingDeactivateId(null);
  };

  const handleUpdate = async (e: FormEvent, botId: string) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch(`/api/mega/system-admin/bots/${botId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          displayName: editDisplayName.trim(),
          description: editDescription.trim() ? editDescription.trim() : null,
          allowedScopes: editScopes,
          allowedPathPrefixes: parsePrefixesInput(editPrefixesInput),
        }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setError(body?.error?.message ?? `${labels.errorPrefix}: ${response.status}`);
        return;
      }
      setEditingBotId(null);
      await loadBots();
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeactivate = async (botId: string) => {
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch(`/api/mega/system-admin/bots/${botId}/deactivate`, {
        method: "POST",
      });
      if (!response.ok) {
        setError(`${labels.errorPrefix}: ${response.status}`);
        return;
      }
      setConfirmingDeactivateId(null);
      await loadBots();
      if (expandedTokensBotId === botId) {
        await loadTokens(botId);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleReactivate = async (botId: string) => {
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch(`/api/mega/system-admin/bots/${botId}/reactivate`, {
        method: "POST",
      });
      if (!response.ok) {
        setError(`${labels.errorPrefix}: ${response.status}`);
        return;
      }
      await loadBots();
    } finally {
      setSubmitting(false);
    }
  };

  if (forbidden) {
    return (
      <main className="p-6" data-testid="admin-bots-forbidden">
        <h1>{labels.title}</h1>
        <p role="alert">{labels.forbidden}</p>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-5xl space-y-8 p-6" data-testid="admin-bots-page">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold">{labels.title}</h1>
        <p className="text-sm text-muted-foreground">{labels.description}</p>
      </header>

      {error ? (
        <p role="alert" className="rounded border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <section aria-label={labels.createTitle} className="rounded-lg border p-4">
        <h2 className="mb-3 text-base font-medium">{labels.createTitle}</h2>
        <form onSubmit={(e) => void handleCreate(e)} className="space-y-3" data-testid="create-bot-form">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm">
              <span>{labels.slugLabel}</span>
              <input
                name="slug"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                placeholder={labels.slugPlaceholder}
                required
                className="rounded border px-2.5 py-1.5"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span>{labels.displayNameLabel}</span>
              <input
                name="displayName"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder={labels.displayNamePlaceholder}
                required
                className="rounded border px-2.5 py-1.5"
              />
            </label>
          </div>
          <label className="flex flex-col gap-1 text-sm">
            <span>{labels.descriptionLabel}</span>
            <input
              name="description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="rounded border px-2.5 py-1.5"
            />
          </label>
          <fieldset className="space-y-1">
            <legend className="text-sm font-medium">{labels.scopesLabel}</legend>
            <div className="flex flex-wrap gap-3">
              {ALL_BOT_SCOPES.map((scope) => (
                <label key={scope} className="inline-flex items-center gap-1.5 text-sm">
                  <input
                    type="checkbox"
                    name={`create-scope-${scope}`}
                    checked={selectedScopes.includes(scope)}
                    onChange={() => toggleScope(selectedScopes, setSelectedScopes, scope)}
                  />
                  <code>{scope}</code>
                </label>
              ))}
            </div>
          </fieldset>
          <label className="flex flex-col gap-1 text-sm">
            <span>{labels.pathPrefixesLabel}</span>
            <input
              name="allowedPathPrefixes"
              value={prefixesInput}
              onChange={(e) => setPrefixesInput(e.target.value)}
              placeholder={labels.pathPrefixesPlaceholder}
              className="rounded border px-2.5 py-1.5"
            />
          </label>
          <button
            type="submit"
            disabled={submitting}
            className="rounded bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground"
          >
            {labels.createSubmit}
          </button>
        </form>
      </section>

      <section className="space-y-3" data-testid="admin-bots-list">
        {!loading && bots.length === 0 ? (
          <p className="text-sm text-muted-foreground">{labels.empty}</p>
        ) : null}

        {bots.map((bot) => (
          <article
            key={bot.id}
            data-bot-id={bot.id}
            data-bot-slug={bot.slug}
            className="space-y-3 rounded-lg border p-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <h3 className="font-medium">{bot.displayName}</h3>
                  <code className="text-xs text-muted-foreground">{bot.slug}</code>
                  <span
                    data-testid={`bot-status-${bot.id}`}
                    className="rounded px-2 py-0.5 text-xs font-medium"
                  >
                    {bot.status === "active" ? labels.statusActive : labels.statusDisabled}
                  </span>
                </div>
                {bot.description ? (
                  <p className="text-sm text-muted-foreground">{bot.description}</p>
                ) : null}
                <div className="flex flex-wrap gap-1.5 text-xs">
                  {bot.allowedScopes.map((s) => (
                    <code key={s} className="rounded bg-muted px-1.5 py-0.5">
                      {s}
                    </code>
                  ))}
                </div>
                <div className="text-xs text-muted-foreground">
                  {bot.allowedPathPrefixes.length > 0
                    ? bot.allowedPathPrefixes.join(", ")
                    : labels.noPathPrefixes}
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  data-testid={`manage-tokens-btn-${bot.id}`}
                  onClick={() => void toggleTokensPanel(bot.id)}
                  className="rounded border px-2.5 py-1 text-xs"
                >
                  {expandedTokensBotId === bot.id ? labels.tokensHide : labels.tokensShow}
                </button>
                <button
                  type="button"
                  onClick={() => startEdit(bot)}
                  className="rounded border px-2.5 py-1 text-xs"
                >
                  {labels.edit}
                </button>
                {bot.status === "active" ? (
                  <button
                    type="button"
                    onClick={() => setConfirmingDeactivateId(bot.id)}
                    className="rounded border px-2.5 py-1 text-xs text-destructive"
                  >
                    {labels.deactivate}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleReactivate(bot.id)}
                    className="rounded border px-2.5 py-1 text-xs"
                  >
                    {labels.reactivate}
                  </button>
                )}
              </div>
            </div>

            {confirmingDeactivateId === bot.id ? (
              <div
                role="alertdialog"
                aria-label={labels.deactivateConfirmTitle}
                data-testid={`deactivate-confirm-${bot.id}`}
                className="space-y-2 rounded border border-destructive/40 bg-destructive/5 p-3 text-sm"
              >
                <p className="font-medium">{labels.deactivateConfirmTitle}</p>
                <p className="text-xs text-muted-foreground">{labels.deactivateConfirmHint}</p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleDeactivate(bot.id)}
                    className="rounded bg-destructive px-2.5 py-1 text-xs text-destructive-foreground"
                  >
                    {labels.deactivateConfirmSubmit}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmingDeactivateId(null)}
                    className="rounded border px-2.5 py-1 text-xs"
                  >
                    {labels.cancel}
                  </button>
                </div>
              </div>
            ) : null}

            {editingBotId === bot.id ? (
              <form
                onSubmit={(e) => void handleUpdate(e, bot.id)}
                data-testid={`edit-bot-form-${bot.id}`}
                className="space-y-3 rounded border bg-muted/20 p-3"
              >
                <h4 className="text-sm font-medium">{labels.editTitle}</h4>
                <label className="flex flex-col gap-1 text-sm">
                  <span>{labels.displayNameLabel}</span>
                  <input
                    name="editDisplayName"
                    value={editDisplayName}
                    onChange={(e) => setEditDisplayName(e.target.value)}
                    required
                    className="rounded border px-2 py-1"
                  />
                </label>
                <label className="flex flex-col gap-1 text-sm">
                  <span>{labels.descriptionLabel}</span>
                  <input
                    name="editDescription"
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                    className="rounded border px-2 py-1"
                  />
                </label>
                <fieldset className="space-y-1">
                  <legend className="text-xs font-medium">{labels.scopesLabel}</legend>
                  <div className="flex flex-wrap gap-3">
                    {ALL_BOT_SCOPES.map((scope) => (
                      <label key={scope} className="inline-flex items-center gap-1.5 text-xs">
                        <input
                          type="checkbox"
                          name={`edit-scope-${scope}`}
                          checked={editScopes.includes(scope)}
                          onChange={() => toggleScope(editScopes, setEditScopes, scope)}
                        />
                        <code>{scope}</code>
                      </label>
                    ))}
                  </div>
                </fieldset>
                <label className="flex flex-col gap-1 text-sm">
                  <span>{labels.pathPrefixesLabel}</span>
                  <input
                    name="editAllowedPathPrefixes"
                    value={editPrefixesInput}
                    onChange={(e) => setEditPrefixesInput(e.target.value)}
                    className="rounded border px-2 py-1"
                  />
                </label>
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="rounded bg-primary px-2.5 py-1 text-xs text-primary-foreground"
                  >
                    {labels.saveSubmit}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingBotId(null)}
                    className="rounded border px-2.5 py-1 text-xs"
                  >
                    {labels.cancel}
                  </button>
                </div>
              </form>
            ) : null}

            {expandedTokensBotId === bot.id ? (() => {
              const tokens = tokensByBot[bot.id] ?? [];
              const activeCount = tokens.filter((tk) => tk.revokedAt === null).length;
              const slotsFull = activeCount >= 2;
              const disabledBot = bot.status !== "active";
              return (
                <div
                  data-testid={`bot-tokens-panel-${bot.id}`}
                  className="space-y-3 rounded border bg-muted/15 p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-sm font-medium">
                      {labels.tokensTitle}{" "}
                      <span data-testid={`bot-token-slots-${bot.id}`} className="text-xs text-muted-foreground">
                        ({activeCount}/2)
                      </span>
                    </h4>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        name="tokenLabel"
                        value={newTokenLabel}
                        onChange={(e) => setNewTokenLabel(e.target.value)}
                        placeholder={labels.tokenLabelPlaceholder}
                        className="rounded border px-2 py-1 text-xs"
                      />
                      <button
                        type="button"
                        data-testid={`issue-token-btn-${bot.id}`}
                        disabled={submitting || slotsFull || disabledBot}
                        onClick={() => void handleIssueToken(bot.id)}
                        className="rounded bg-primary px-2.5 py-1 text-xs text-primary-foreground disabled:opacity-50"
                      >
                        {labels.tokenIssue}
                      </button>
                    </div>
                  </div>
                  {slotsFull ? (
                    <p data-testid={`slots-full-hint-${bot.id}`} className="text-xs text-amber-600">
                      {labels.tokenSlotsFullHint}
                    </p>
                  ) : null}
                  {disabledBot ? (
                    <p className="text-xs text-muted-foreground">{labels.tokenBotDisabledHint}</p>
                  ) : null}
                  {tokens.length === 0 ? (
                    <p className="text-xs text-muted-foreground">{labels.tokensEmpty}</p>
                  ) : (
                    <ul className="space-y-1.5 text-xs">
                      {tokens.map((tk) => (
                        <li
                          key={tk.id}
                          data-token-id={tk.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded border px-2.5 py-1.5"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <code className="font-mono">{tk.tokenPrefix}…</code>
                            {tk.label ? <span>{tk.label}</span> : null}
                            <span data-testid={`token-status-${tk.id}`} className="rounded bg-muted px-1.5 py-0.5">
                              {tk.revokedAt ? labels.tokenStatusRevoked : labels.tokenStatusActive}
                            </span>
                            <span className="text-muted-foreground">{tk.createdAt}</span>
                          </div>
                          {tk.revokedAt === null ? (
                            confirmingRevokeTokenId === tk.id ? (
                              <div className="flex gap-1.5">
                                <button
                                  type="button"
                                  data-testid={`confirm-revoke-token-${tk.id}`}
                                  disabled={submitting}
                                  onClick={() => void handleRevokeToken(bot.id, tk.id)}
                                  className="rounded bg-destructive px-2 py-0.5 text-destructive-foreground"
                                >
                                  {labels.tokenRevokeConfirm}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmingRevokeTokenId(null)}
                                  className="rounded border px-2 py-0.5"
                                >
                                  {labels.cancel}
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                data-testid={`revoke-token-btn-${tk.id}`}
                                onClick={() => setConfirmingRevokeTokenId(tk.id)}
                                className="rounded border px-2 py-0.5 text-destructive"
                              >
                                {labels.tokenRevoke}
                              </button>
                            )
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })() : null}
          </article>
        ))}
      </section>

      <BotTokenOnceDialog
        locale={locale}
        plaintextToken={oneTimePlaintextToken}
        onClose={clearOneTimeToken}
      />
    </main>
  );
}
