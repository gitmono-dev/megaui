"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useTranslation } from "@/hooks/use-translation";

const MEGA2_SCOPES = new Set(["code:read", "cl:read", "cl:collab_write", "traces:read"]);
export const DEFAULT_GRANT_TTL_SECONDS = 1800;
export const MAX_GRANT_TTL_SECONDS = 86400;

export interface GrantableBotOption {
  id: string;
  slug: string;
  displayName: string;
  description: string | null;
  allowedScopes: string[];
  allowedPathPrefixes: string[];
}

export interface IssuedGrantOnceState {
  grantId: string;
  plaintextGrant: string;
  expiresAt: string;
}

export interface BotGrantDialogProps {
  readonly open: boolean;
  readonly bots: readonly GrantableBotOption[];
  readonly onClose: () => void;
  readonly onIssued: () => void | Promise<void>;
}

function formatRemaining(expiresAtIso: string, nowMs: number): string {
  const remainingSec = Math.max(
    0,
    Math.floor((new Date(expiresAtIso).getTime() - nowMs) / 1000),
  );
  const h = Math.floor(remainingSec / 3600);
  const m = Math.floor((remainingSec % 3600) / 60);
  const s = remainingSec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

/**
 * BOT-35: Synchronous user grant issuance dialog.
 * - Default TTL 1800s (30m), hard max 86400s (24h), zero renew controls.
 * - Strictly constrains selection to selected active bot's allowedScopes & allowedPathPrefixes.
 * - Displays one-time `mgrant_` secret with live countdown; clears memory & interval on close/unmount.
 */
export function BotGrantDialog({
  open,
  bots,
  onClose,
  onIssued,
}: BotGrantDialogProps) {
  const { t } = useTranslation();
  const labels = t.workspace.settings.botGrants;

  const [selectedBotId, setSelectedBotId] = useState<string>(bots[0]?.id ?? "");
  const [label, setLabel] = useState("");
  const [ttlInput, setTtlInput] = useState(String(DEFAULT_GRANT_TTL_SECONDS));
  const [selectedScopes, setSelectedScopes] = useState<string[]>([]);
  const [selectedPaths, setSelectedPaths] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issuedOnce, setIssuedOnce] = useState<IssuedGrantOnceState | null>(null);
  const [copied, setCopied] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const selectedBot = useMemo(
    () => bots.find((b) => b.id === selectedBotId) ?? bots[0] ?? null,
    [bots, selectedBotId],
  );

  // Sync defaults whenever dialog opens or selected bot changes
  useEffect(() => {
    if (!open) {
      setIssuedOnce(null);
      setCopied(false);
      setError(null);
      return;
    }
    if (selectedBot) {
      setSelectedBotId(selectedBot.id);
      setSelectedScopes([...selectedBot.allowedScopes]);
      setSelectedPaths([...selectedBot.allowedPathPrefixes]);
    }
    setTtlInput(String(DEFAULT_GRANT_TTL_SECONDS));
    setLabel("");
    setError(null);
  }, [open, selectedBot]);

  // Live countdown timer — always cleaned up on close or unmount
  useEffect(() => {
    if (!open || !issuedOnce) {
      return;
    }
    setNowMs(Date.now());
    const id = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => {
      clearInterval(id);
    };
  }, [open, issuedOnce]);

  // Clear secret from memory on unmount
  useEffect(() => {
    return () => {
      setIssuedOnce(null);
    };
  }, []);

  if (!open) {
    return null;
  }

  const handleClose = () => {
    setIssuedOnce(null);
    setCopied(false);
    setError(null);
    onClose();
  };

  const toggleItem = (
    current: readonly string[],
    setter: (next: string[]) => void,
    item: string,
  ) => {
    if (current.includes(item)) {
      setter(current.filter((x) => x !== item));
    } else {
      setter([...current, item]);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!selectedBot) return;

    const ttlNum = Number(ttlInput);
    if (
      !Number.isFinite(ttlNum) ||
      !Number.isInteger(ttlNum) ||
      ttlNum <= 0 ||
      ttlNum > MAX_GRANT_TTL_SECONDS
    ) {
      setError(labels.ttlInvalidError);
      return;
    }
    if (selectedScopes.length === 0) {
      setError(labels.scopesRequiredError);
      return;
    }
    const needsMega2Path = selectedScopes.some((s) => MEGA2_SCOPES.has(s));
    if (needsMega2Path && selectedPaths.length === 0) {
      setError(labels.pathsRequiredError);
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/mega/bot-grants", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          botId: selectedBot.id,
          label: label.trim() ? label.trim() : null,
          scopes: selectedScopes,
          pathPrefixes: selectedPaths,
          ttlSeconds: ttlNum,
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
        data: {
          grant: { id: string; expiresAt: string };
          plaintextGrant: string;
        };
      };
      setIssuedOnce({
        grantId: payload.data.grant.id,
        plaintextGrant: payload.data.plaintextGrant,
        expiresAt: payload.data.grant.expiresAt,
      });
      setCopied(false);
      await onIssued();
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopy = async () => {
    if (!issuedOnce) return;
    try {
      await navigator.clipboard?.writeText(issuedOnce.plaintextGrant);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={issuedOnce ? labels.onceTitle : labels.dialogTitle}
      data-testid="bot-grant-dialog"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    >
      <div className="w-full max-w-lg space-y-4 rounded-lg border bg-background p-5 shadow-lg">
        {issuedOnce ? (
          <div className="space-y-4" data-testid="bot-grant-once-view">
            <h2 className="text-base font-semibold">{labels.onceTitle}</h2>
            <p className="text-xs text-muted-foreground">{labels.onceWarning}</p>
            <div className="rounded border bg-muted p-3">
              <code
                data-testid="bot-grant-plaintext"
                className="break-all font-mono text-xs select-all"
              >
                {issuedOnce.plaintextGrant}
              </code>
            </div>
            <p className="text-xs font-medium" data-testid="bot-grant-countdown">
              {labels.countdownLabel}: {formatRemaining(issuedOnce.expiresAt, nowMs)}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                data-testid="bot-grant-copy-btn"
                onClick={() => void handleCopy()}
                className="rounded border px-3 py-1.5 text-xs font-medium"
              >
                {copied ? labels.copied : labels.copyGrant}
              </button>
              <button
                type="button"
                data-testid="bot-grant-close-btn"
                onClick={handleClose}
                className="rounded bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground"
              >
                {labels.closeOnce}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3" data-testid="bot-grant-form">
            <h2 className="text-base font-semibold">{labels.dialogTitle}</h2>
            {error ? (
              <p role="alert" data-testid="bot-grant-error" className="rounded border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive">
                {error}
              </p>
            ) : null}

            {!selectedBot ? (
              <p className="text-xs text-muted-foreground">{labels.noActiveBots}</p>
            ) : (
              <>
                <label className="flex flex-col gap-1 text-xs">
                  <span>{labels.selectBotLabel}</span>
                  <select
                    name="botId"
                    value={selectedBot.id}
                    onChange={(e) => {
                      const nextBot = bots.find((b) => b.id === e.target.value);
                      setSelectedBotId(e.target.value);
                      if (nextBot) {
                        setSelectedScopes([...nextBot.allowedScopes]);
                        setSelectedPaths([...nextBot.allowedPathPrefixes]);
                      }
                    }}
                    className="rounded border px-2 py-1.5"
                  >
                    {bots.map((bot) => (
                      <option key={bot.id} value={bot.id}>
                        {bot.displayName} ({bot.slug})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1 text-xs">
                  <span>{labels.labelField}</span>
                  <input
                    name="grantLabel"
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    placeholder={labels.labelPlaceholder}
                    className="rounded border px-2 py-1.5"
                  />
                </label>

                <label className="flex flex-col gap-1 text-xs">
                  <span>{labels.ttlLabel}</span>
                  <input
                    type="number"
                    name="ttlSeconds"
                    value={ttlInput}
                    onChange={(e) => setTtlInput(e.target.value)}
                    className="rounded border px-2 py-1.5"
                  />
                </label>

                <fieldset className="space-y-1">
                  <legend className="text-xs font-medium">{labels.scopesLabel}</legend>
                  <div className="flex flex-wrap gap-3">
                    {selectedBot.allowedScopes.map((scope) => (
                      <label key={scope} className="inline-flex items-center gap-1.5 text-xs">
                        <input
                          type="checkbox"
                          name={`grant-scope-${scope}`}
                          checked={selectedScopes.includes(scope)}
                          onChange={() => toggleItem(selectedScopes, setSelectedScopes, scope)}
                        />
                        <code>{scope}</code>
                      </label>
                    ))}
                  </div>
                </fieldset>

                {selectedBot.allowedPathPrefixes.length > 0 ? (
                  <fieldset className="space-y-1">
                    <legend className="text-xs font-medium">{labels.pathPrefixesLabel}</legend>
                    <div className="flex flex-wrap gap-3">
                      {selectedBot.allowedPathPrefixes.map((prefix) => (
                        <label key={prefix} className="inline-flex items-center gap-1.5 text-xs">
                          <input
                            type="checkbox"
                            name={`grant-path-${prefix}`}
                            checked={selectedPaths.includes(prefix)}
                            onChange={() => toggleItem(selectedPaths, setSelectedPaths, prefix)}
                          />
                          <code>{prefix}</code>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                ) : (
                  <p className="text-xs text-muted-foreground">{labels.noPathPrefixes}</p>
                )}
              </>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={handleClose}
                className="rounded border px-3 py-1.5 text-xs"
              >
                {labels.cancel}
              </button>
              <button
                type="submit"
                data-testid="bot-grant-submit-btn"
                disabled={submitting || !selectedBot}
                className="rounded bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-50"
              >
                {labels.submitIssue}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
