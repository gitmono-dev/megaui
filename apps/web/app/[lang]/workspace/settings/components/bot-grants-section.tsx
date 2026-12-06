"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "@/hooks/use-translation";
import {
  BotGrantDialog,
  type GrantableBotOption,
} from "./bot-grant-dialog";

export interface UserBotGrantRow {
  id: string;
  botId: string;
  botSlug?: string;
  botDisplayName?: string;
  userId: string;
  label: string | null;
  grantPrefix: string;
  scopes: string[];
  pathPrefixes: string[];
  resourceIds: string[];
  expiresAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

function resolveGrantStatus(
  grant: UserBotGrantRow,
  nowMs: number,
): "active" | "revoked" | "expired" {
  if (grant.revokedAt !== null) return "revoked";
  if (new Date(grant.expiresAt).getTime() <= nowMs) return "expired";
  return "active";
}

export function BotGrantsSection() {
  const { t } = useTranslation();
  const labels = t.workspace.settings.botGrants;

  const [grants, setGrants] = useState<readonly UserBotGrantRow[]>([]);
  const [bots, setBots] = useState<readonly GrantableBotOption[]>([]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const loadGrants = useCallback(async () => {
    setLoading(true);
    try {
      const [grantsRes, botsRes] = await Promise.all([
        fetch("/api/mega/bot-grants", { cache: "no-store" }),
        fetch("/api/mega/bot-grants/bots", { cache: "no-store" }),
      ]);
      if (!grantsRes.ok) {
        setError(`${labels.errorPrefix}: ${grantsRes.status}`);
        return;
      }
      const payload = (await grantsRes.json()) as {
        data: { grants: readonly UserBotGrantRow[] };
      };
      setGrants(payload.data.grants);
      if (botsRes.ok) {
        const botsPayload = (await botsRes.json()) as {
          data: { bots: readonly GrantableBotOption[] };
        };
        setBots(botsPayload.data.bots);
      }
      setError(null);
    } finally {
      setLoading(false);
    }
  }, [labels.errorPrefix]);

  useEffect(() => {
    void loadGrants();
  }, [loadGrants]);

  const handleRevoke = async (grantId: string) => {
    setRevokingId(grantId);
    setError(null);
    try {
      const response = await fetch(`/api/mega/bot-grants/${grantId}/revoke`, {
        method: "POST",
      });
      if (!response.ok) {
        setError(`${labels.errorPrefix}: ${response.status}`);
        return;
      }
      await loadGrants();
    } finally {
      setRevokingId(null);
    }
  };

  const nowMs = Date.now();

  return (
    <section
      aria-label={labels.title}
      data-testid="bot-grants-section"
      className="space-y-4"
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-lg font-semibold">{labels.title}</h1>
          <p className="text-sm text-muted-foreground">{labels.description}</p>
        </div>
        <button
          type="button"
          data-testid="open-issue-grant-btn"
          onClick={() => setDialogOpen(true)}
          className="rounded bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground"
        >
          {labels.issueButton}
        </button>
      </header>

      {error ? (
        <p role="alert" className="rounded border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {loading ? (
        <p className="text-sm text-muted-foreground">{labels.loading}</p>
      ) : grants.length === 0 ? (
        <p className="text-sm text-muted-foreground">{labels.empty}</p>
      ) : (
        <ul className="space-y-3" data-testid="bot-grants-list">
          {grants.map((grant) => {
            const status = resolveGrantStatus(grant, nowMs);
            const statusText =
              status === "active"
                ? labels.statusActive
                : status === "revoked"
                  ? labels.statusRevoked
                  : labels.statusExpired;
            return (
              <li
                key={grant.id}
                data-grant-id={grant.id}
                className="flex flex-wrap items-start justify-between gap-3 rounded-lg border p-3.5"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">
                      {grant.botDisplayName ?? grant.botSlug ?? grant.botId}
                    </span>
                    {grant.label ? (
                      <span className="text-xs text-muted-foreground">({grant.label})</span>
                    ) : null}
                    <code className="text-xs text-muted-foreground">{grant.grantPrefix}…</code>
                    <span
                      data-testid={`grant-status-${grant.id}`}
                      className="rounded bg-muted px-2 py-0.5 text-xs font-medium"
                    >
                      {statusText}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 text-xs">
                    <span className="text-muted-foreground">{labels.scopesLabel}:</span>
                    {grant.scopes.map((scope) => (
                      <code key={scope} className="rounded bg-muted px-1.5 py-0.5">
                        {scope}
                      </code>
                    ))}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    <span>{labels.pathPrefixesLabel}: </span>
                    {grant.pathPrefixes.length > 0
                      ? grant.pathPrefixes.join(", ")
                      : labels.noPathPrefixes}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {labels.expiresAtLabel}: {grant.expiresAt}
                  </div>
                </div>

                {status === "active" ? (
                  <button
                    type="button"
                    data-testid={`revoke-grant-btn-${grant.id}`}
                    disabled={revokingId === grant.id}
                    onClick={() => void handleRevoke(grant.id)}
                    className="rounded border px-2.5 py-1 text-xs text-destructive"
                  >
                    {labels.revoke}
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <BotGrantDialog
        open={dialogOpen}
        bots={bots}
        onClose={() => setDialogOpen(false)}
        onIssued={loadGrants}
      />
    </section>
  );
}
