"use client";

import { useRef, useState } from "react";

import { MEGA_SPACING_TOKENS, MEGA_TOKENS } from "@megaui/ui/tokens";
import { RoamComposer, type RoamComposerHandle, type RoamComposerPayload } from "@/components/roam-composer";

const EMPTY_PAYLOAD: RoamComposerPayload = { markdown: "", lexicalJson: "", isEmpty: true };

export function ChatComposer({
  disabled,
  hint,
  onSend,
  placeholder,
  sendAriaLabel,
  testId = "composer",
}: {
  disabled?: boolean;
  hint?: string;
  onSend: (body: string, bodyJson?: string) => void | Promise<void>;
  placeholder: string;
  sendAriaLabel: string;
  testId?: string;
}) {
  const [draft, setDraft] = useState<RoamComposerPayload>(EMPTY_PAYLOAD);
  const composerRef = useRef<RoamComposerHandle>(null);

  const submit = async (override?: RoamComposerPayload) => {
    const payload = override ?? draft;
    const body = payload.markdown.trim();
    if ((!body && payload.isEmpty) || disabled) return;
    try {
      await onSend(body || " ", payload.lexicalJson || undefined);
      composerRef.current?.clear();
      setDraft(EMPTY_PAYLOAD);
    } catch {
      // Keep draft so the user can retry after a failed send.
    }
  };

  return (
    <form
      data-mega-chat={testId}
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
      style={{
        borderTop: `1px solid ${MEGA_TOKENS.border}`,
        display: "flex",
        flexDirection: "column",
        gap: MEGA_SPACING_TOKENS[4],
        paddingTop: MEGA_SPACING_TOKENS[8],
      }}
    >
      <div style={{ alignItems: "flex-end", display: "flex", gap: MEGA_SPACING_TOKENS[8] }}>
        <div
          style={{
            background: MEGA_TOKENS.bg,
            border: `1px solid ${MEGA_TOKENS.border}`,
            borderRadius: "var(--mega-control-radius)",
            flex: 1,
            minWidth: 0,
            padding: "4px 10px",
          }}
        >
          <RoamComposer
            aria-label={placeholder}
            compact
            composerRef={composerRef}
            data-mega-chat={`${testId}-input`}
            disabled={disabled}
            minHeight={36}
            onChangePayload={setDraft}
            onSend={(payload) => {
              void submit(payload);
            }}
            placeholder={placeholder}
            sendMode="enter"
            value={draft.markdown}
          />
        </div>
        <button
          aria-label={sendAriaLabel}
          data-mega-chat={`${testId}-send`}
          disabled={disabled || (draft.isEmpty && !draft.markdown.trim())}
          type="submit"
        >
          {sendAriaLabel}
        </button>
      </div>
      {hint ? (
        <span style={{ color: MEGA_TOKENS.muted, fontSize: "12px", lineHeight: 1.3 }}>
          {hint}
        </span>
      ) : null}
    </form>
  );
}
