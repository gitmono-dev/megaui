import { RoamComposer } from "@/components/roam-composer";
import { MEGA_RADIUS_TOKENS, MEGA_SPACING_TOKENS, MEGA_TOKENS } from "@megaui/ui/tokens";

interface IssueCommentComposerProps {
  readonly closeLabel: string;
  readonly closePending: boolean;
  readonly comment: string;
  readonly commentPending: boolean;
  readonly placeholder: string;
  readonly reopenLabel: string;
  readonly reopenPending: boolean;
  readonly state: "open" | "closed";
  readonly submitLabel: string;
  readonly submittingLabel: string;
  readonly onClose: () => void;
  readonly onCommentChange: (value: string) => void;
  readonly onCommentJsonChange?: (json: string) => void;
  readonly onReopen: () => void;
  readonly onSubmit: () => void;
}

export function IssueCommentComposer({
  closeLabel,
  closePending,
  comment,
  commentPending,
  placeholder,
  reopenLabel,
  reopenPending,
  state,
  submitLabel,
  submittingLabel,
  onClose,
  onCommentChange,
  onCommentJsonChange,
  onReopen,
  onSubmit,
}: IssueCommentComposerProps) {
  return (
    <section
      data-mega-issues="composer"
      style={{
        background: MEGA_TOKENS.bg,
        border: `1px solid ${MEGA_TOKENS.border}`,
        borderRadius: MEGA_RADIUS_TOKENS.md,
        marginTop: `calc(${MEGA_SPACING_TOKENS[8]} * 2)`,
        padding: `${MEGA_SPACING_TOKENS[8]} calc(${MEGA_SPACING_TOKENS[8]} * 1.5)`,
      }}
    >
      <RoamComposer
        data-mega-issues="comment-draft"
        minHeight={96}
        onChange={onCommentChange}
        onChangePayload={(payload) => onCommentJsonChange?.(payload.lexicalJson)}
        onSend={() => {
          if (comment.trim() && !commentPending) onSubmit();
        }}
        placeholder={placeholder}
        sendMode="mod-enter"
        value={comment}
      />
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: MEGA_SPACING_TOKENS[8],
          marginTop: MEGA_SPACING_TOKENS[8],
        }}
      >
        <button
          data-mega-issues="comment-submit"
          disabled={commentPending || !comment.trim()}
          onClick={onSubmit}
          type="button"
        >
          {commentPending ? submittingLabel : submitLabel}
        </button>
        {state === "open" ? (
          <button data-mega-issues="close" disabled={closePending} onClick={onClose} type="button">
            {closeLabel}
          </button>
        ) : (
          <button
            data-mega-issues="reopen"
            disabled={reopenPending}
            onClick={onReopen}
            type="button"
          >
            {reopenLabel}
          </button>
        )}
      </div>
    </section>
  );
}
