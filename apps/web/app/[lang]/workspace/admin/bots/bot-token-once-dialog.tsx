"use client";

import { useEffect, useState } from "react";
import { getTranslation, type SupportedLocale } from "@megaui/i18n";

export interface BotTokenOnceDialogProps {
  readonly locale: SupportedLocale;
  readonly plaintextToken: string | null;
  readonly onClose: () => void;
}

/**
 * BOT-34 (DEFER-ADM-02): Displays a newly issued `mbot_` plaintext token once.
 * Holds zero persistence (no localStorage, sessionStorage, URL, or query cache)
 * and clears caller state on close or unmount.
 */
export function BotTokenOnceDialog({
  locale,
  plaintextToken,
  onClose,
}: BotTokenOnceDialogProps) {
  const t = getTranslation(locale);
  const labels = t.workspace.admin.bots;
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setCopied(false);
    return () => {
      if (plaintextToken !== null) {
        onClose();
      }
    };
  }, [plaintextToken, onClose]);

  if (!plaintextToken) {
    return null;
  }

  const handleCopy = async () => {
    try {
      await navigator.clipboard?.writeText(plaintextToken);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={labels.tokenOnceTitle}
      data-testid="bot-token-once-dialog"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    >
      <div className="w-full max-w-lg space-y-4 rounded-lg border bg-background p-5 shadow-lg">
        <h2 className="text-base font-semibold">{labels.tokenOnceTitle}</h2>
        <p className="text-xs text-muted-foreground">{labels.tokenOnceWarning}</p>
        <div className="rounded border bg-muted p-3">
          <code
            data-testid="bot-token-plaintext"
            className="break-all font-mono text-xs select-all"
          >
            {plaintextToken}
          </code>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            data-testid="bot-token-copy-btn"
            onClick={() => void handleCopy()}
            className="rounded border px-3 py-1.5 text-xs font-medium"
          >
            {copied ? labels.tokenCopied : labels.tokenCopy}
          </button>
          <button
            type="button"
            data-testid="bot-token-once-close-btn"
            onClick={onClose}
            className="rounded bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground"
          >
            {labels.tokenOnceClose}
          </button>
        </div>
      </div>
    </div>
  );
}
