"use client";

import { MEGA_RADIUS_TOKENS, MEGA_SPACING_TOKENS, MEGA_TOKENS } from "@megaui/ui/tokens";

export interface DocDeleteDialogLabels {
  title: string;
  description: string;
  referencedHint: string;
  unreferencedHint: string;
  cancel: string;
  confirm: string;
  deleting: string;
}

export interface DocDeleteDialogProps {
  docTitle: string;
  referenceCount?: number;
  deleting: boolean;
  labels: DocDeleteDialogLabels;
  onCancel(): void;
  onConfirm(): void;
}

/** Confirmation dialog for deleting a document with reference-unlinking notice. */
export function DocDeleteDialog({
  docTitle,
  referenceCount = 0,
  deleting,
  labels,
  onCancel,
  onConfirm,
}: DocDeleteDialogProps) {
  const hint =
    referenceCount > 0
      ? labels.referencedHint.replace("{count}", String(referenceCount))
      : labels.unreferencedHint;

  return (
    <div
      data-mega-docs="delete-dialog"
      onClick={(event) => {
        if (!deleting && event.target === event.currentTarget) onCancel();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={labels.title}
      style={{
        background: "color-mix(in srgb, var(--mega-text) 32%, transparent)",
        inset: 0,
        position: "fixed",
        zIndex: 40,
      }}
    >
      <div
        style={{
          background: MEGA_TOKENS.bg,
          border: `1px solid ${MEGA_TOKENS.border}`,
          borderRadius: `calc(${MEGA_RADIUS_TOKENS.md} * 3)`,
          boxShadow: "0 20px 60px rgba(0,0,0,0.25)",
          left: "50%",
          maxWidth: 440,
          padding: `calc(${MEGA_SPACING_TOKENS[8]} * 2.5)`,
          position: "absolute",
          top: "24%",
          transform: "translateX(-50%)",
          width: "90%",
        }}
      >
        <h2
          style={{
            color: MEGA_TOKENS.text,
            fontSize: "calc(var(--mega-density-font-size) + 3px)",
            fontWeight: 700,
            margin: 0,
          }}
        >
          {labels.title}
        </h2>
        <p
          style={{
            color: MEGA_TOKENS.text,
            fontSize: "var(--mega-density-font-size)",
            margin: `${MEGA_SPACING_TOKENS[8]} 0 ${MEGA_SPACING_TOKENS[6]}`,
            overflowWrap: "anywhere",
          }}
        >
          {labels.description.replace("{title}", docTitle)}
        </p>
        <p
          data-mega-docs="delete-unlink-hint"
          style={{
            background: `color-mix(in srgb, ${MEGA_TOKENS.warning} 10%, transparent)`,
            border: `1px solid color-mix(in srgb, ${MEGA_TOKENS.warning} 32%, ${MEGA_TOKENS.border})`,
            borderRadius: `calc(${MEGA_RADIUS_TOKENS.md} * 1.5)`,
            color: MEGA_TOKENS.text,
            fontSize: "calc(var(--mega-density-font-size) - 1px)",
            lineHeight: 1.5,
            margin: 0,
            padding: `${MEGA_SPACING_TOKENS[8]} calc(${MEGA_SPACING_TOKENS[8]} + ${MEGA_SPACING_TOKENS[4]})`,
          }}
        >
          {hint}
        </p>
        <div
          style={{
            display: "flex",
            gap: MEGA_SPACING_TOKENS[8],
            justifyContent: "flex-end",
            marginTop: `calc(${MEGA_SPACING_TOKENS[8]} * 2)`,
          }}
        >
          <button
            data-mega-docs="delete-cancel"
            disabled={deleting}
            onClick={onCancel}
            style={{
              background: "transparent",
              border: `1px solid ${MEGA_TOKENS.border}`,
              borderRadius: `calc(${MEGA_RADIUS_TOKENS.md} * 1.75)`,
              color: MEGA_TOKENS.text,
              cursor: deleting ? "not-allowed" : "pointer",
              fontFamily: "inherit",
              fontSize: "calc(var(--mega-density-font-size) - 1px)",
              padding: `${MEGA_SPACING_TOKENS[6]} calc(${MEGA_SPACING_TOKENS[8]} + ${MEGA_SPACING_TOKENS[4]})`,
            }}
            type="button"
          >
            {labels.cancel}
          </button>
          <button
            data-mega-docs="delete-confirm"
            disabled={deleting}
            onClick={onConfirm}
            style={{
              background: MEGA_TOKENS.danger,
              border: "none",
              borderRadius: `calc(${MEGA_RADIUS_TOKENS.md} * 1.75)`,
              color: MEGA_TOKENS.accentForeground,
              cursor: deleting ? "not-allowed" : "pointer",
              fontFamily: "inherit",
              fontSize: "calc(var(--mega-density-font-size) - 1px)",
              fontWeight: 600,
              opacity: deleting ? 0.65 : 1,
              padding: `${MEGA_SPACING_TOKENS[6]} calc(${MEGA_SPACING_TOKENS[8]} + ${MEGA_SPACING_TOKENS[4]})`,
            }}
            type="button"
          >
            {deleting ? labels.deleting : labels.confirm}
          </button>
        </div>
      </div>
    </div>
  );
}
