"use client";

import { Pencil } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import type { ChatMessage as ChatMessageModel, Reaction } from "@megaui/core";
import { BotAttributionBadge, ChatMessage, ReactionsBar } from "@megaui/ui/composites";
import { useFixedRowVirtualizer } from "@megaui/ui/file-tree";
import { MEGA_SPACING_TOKENS, MEGA_TOKENS } from "@megaui/ui/tokens";

import { useTranslation } from "@/hooks/use-translation";
import { messagePlainText, messageTime } from "./message-body";
import { RoamComposer, type RoamComposerPayload } from "@/components/roam-composer";
import { RoamContentView } from "@/components/roam-content-view";

const ROW_HEIGHT = 96;
const VIRTUALIZE_THRESHOLD = 60;
const REACTION_EMOJIS = [
  "👍", "🎉", "🚀", "❤️", "😂", "🔥", "👀", "✅",
  "👏", "🙌", "🙏", "💯", "💪", "🤝", "👌", "👎",
  "😀", "🥰", "😎", "🤔", "😮", "😅", "😭", "😢",
  "🤣", "🥳", "🤩", "😆", "😬", "😡", "🫡", "👋",
  "💡", "✨", "⭐", "💜", "💙", "☕", "🍻", "🎯",
];

const REACTION_ICONS = new Map(REACTION_EMOJIS.map((emoji) => {
  const glyph = emoji.replace(/\uFE0F/g, "");
  return [glyph, Array.from(glyph, (char) => char.codePointAt(0)!.toString(16)).join("-")];
}));

function renderReaction(emoji: string) {
  const id = REACTION_ICONS.get(emoji.replace(/\uFE0F/g, ""));
  if (!id) return emoji;
  return (
    <>
      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 36 36">
        <use href={`/twemoji/reactions.svg#e-${id}`} />
      </svg>
      <span className="sr-only">{emoji}</span>
    </>
  );
}

export function MessageList({
  botDelegatedBy,
  botTagLabel,
  cancelEditLabel,
  editedLabel,
  editLabel,
  jumpToLatestLabel,
  listAriaLabel,
  messages,
  onEdit,
  onOpenThread,
  onReaction,
  reactionAddLabel,
  saveEditLabel,
  selfUserId,
  threadRepliesLabel,
  threadRoots,
}: {
  botDelegatedBy?: string;
  botTagLabel?: string;
  cancelEditLabel?: string;
  editedLabel: string;
  editLabel?: string;
  jumpToLatestLabel: string;
  listAriaLabel: string;
  messages: readonly ChatMessageModel[];
  onEdit?: (messageId: string, body: string, bodyJson?: string) => unknown;
  onOpenThread?: (rootMessageId: string) => void;
  onReaction: (messageId: string, emoji: string) => void;
  reactionAddLabel: string;
  saveEditLabel?: string;
  selfUserId?: string;
  threadRepliesLabel: (count: number) => string;
  threadRoots?: ReadonlyMap<string, number>;
}) {
  const { locale } = useTranslation();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [showJump, setShowJump] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [draftJson, setDraftJson] = useState<string | undefined>(undefined);
  const virtualize = messages.length >= VIRTUALIZE_THRESHOLD && !messages.some((message) =>
    /\n|!\[/.test(messagePlainText(message)) || message.bodyJson?.includes('"mega-image"'),
  );

  const virtualizer = useFixedRowVirtualizer({
    count: virtualize ? messages.length : 0,
    getScrollElement: () => scrollRef.current,
    rowHeight: ROW_HEIGHT,
  });

  useEffect(() => {
    const element = scrollRef.current;
    if (!element || !virtualize) {
      setShowJump(false);
      return;
    }
    const onScroll = () => {
      const distance = element.scrollHeight - element.scrollTop - element.clientHeight;
      setShowJump(distance > ROW_HEIGHT * 3);
    };
    onScroll();
    element.addEventListener("scroll", onScroll, { passive: true });
    return () => element.removeEventListener("scroll", onScroll);
  }, [virtualize, messages.length]);

  const jumpToLatest = () => {
    const element = scrollRef.current;
    if (!element) return;
    if (virtualize) {
      virtualizer.scrollToIndex(Math.max(0, messages.length - 1));
    } else {
      element.scrollTop = element.scrollHeight;
    }
  };

  const renderRow = (message: ChatMessageModel, index: number) => {
    const prev = index > 0 ? messages[index - 1] : undefined;
    // ADR-BOT-05 (BOT-39): compare both author.id AND botAttribution?.id so human vs Bot
    // or distinct Bots acting for the same delegator never collapse into one grouped header.
    const grouped = Boolean(
      prev &&
        prev.author.id === message.author.id &&
        (prev.botAttribution?.id ?? null) === (message.botAttribution?.id ?? null),
    );
    const replyCount = threadRoots?.get(message.id) ?? 0;
    const reactions = {
      renderEmoji: renderReaction,
      reactions: message.reactions as Reaction[],
      onReactionToggle: (reaction: Reaction) => onReaction(message.id, reaction.emoji),
      addAction: {
        label: reactionAddLabel,
        emojiOptions: REACTION_EMOJIS,
        onAdd: (emoji: string) => onReaction(message.id, emoji),
      },
    };
    const canEdit = Boolean(onEdit && selfUserId && message.author.id === selfUserId && editLabel);

    if (editingId === message.id) {
      const saveEdit = (payload?: RoamComposerPayload) => {
        const text = (payload?.markdown ?? draft).trim();
        const nextJson = payload?.lexicalJson ?? draftJson;
        if (!text) return;
        void Promise.resolve(onEdit?.(message.id, text, nextJson)).then(() => {
          setEditingId(null);
          setDraft("");
          setDraftJson(undefined);
        });
      };
      return (
        <div data-mega-chat="message-row" data-message-id={message.id} style={{ minHeight: ROW_HEIGHT }}>
          <div style={{ background: MEGA_TOKENS.bg, border: `1px solid ${MEGA_TOKENS.border}`, borderRadius: "var(--mega-control-radius)", padding: "4px 10px" }}>
            <RoamComposer
              bodyJson={draftJson}
              compact
              data-mega-chat="message-edit-input"
              minHeight={48}
              onChangePayload={(payload) => {
                setDraft(payload.markdown);
                setDraftJson(payload.lexicalJson);
              }}
              onSend={saveEdit}
              placeholder={editLabel ?? ""}
              sendMode="enter"
              value={draft}
            />
          </div>
          <div style={{ display: "flex", gap: MEGA_SPACING_TOKENS[8], marginTop: MEGA_SPACING_TOKENS[8] }}>
            <button
              data-mega-chat="message-edit-save"
              disabled={!draft.trim()}
              onClick={() => saveEdit()}
              type="button"
            >
              {saveEditLabel}
            </button>
            <button
              data-mega-chat="message-edit-cancel"
              onClick={() => {
                setEditingId(null);
                setDraft("");
                setDraftJson(undefined);
              }}
              type="button"
            >
              {cancelEditLabel}
            </button>
          </div>
        </div>
      );
    }

    return (
      <div data-mega-chat="message-row" data-message-id={message.id}>
        <ChatMessage
          after={
            <div data-mega-chat="message-actions">
              <ReactionsBar {...reactions} />
              {canEdit ? (
                <button
                  aria-label={editLabel}
                  title={editLabel}
                  data-mega-control="chat-edit"
                  data-mega-chat="message-edit"
                  onClick={() => {
                    setEditingId(message.id);
                    setDraft(messagePlainText(message));
                    setDraftJson(message.bodyJson);
                  }}
                  type="button"
                >
                  <Pencil aria-hidden="true" size={15} />
                </button>
              ) : null}
              {onOpenThread ? (
                <button
                  data-mega-control="chat-thread"
                  data-mega-chat="thread-open"
                  onClick={() => onOpenThread(message.id)}
                  style={{ color: replyCount > 0 ? MEGA_TOKENS.accent : MEGA_TOKENS.muted }}
                  type="button"
                >
                  {threadRepliesLabel(replyCount)}
                </button>
              ) : null}
            </div>
          }
          attribution={
            message.botAttribution ? (
              <BotAttributionBadge
                botDisplayName={message.botAttribution.displayName}
                botTagLabel={botTagLabel ?? "Bot"}
                delegatedLabel={(botDelegatedBy ?? "{user}").replace(
                  "{user}",
                  message.author.displayName,
                )}
              />
            ) : undefined
          }
          author={{
            id: message.author.id,
            displayName: message.author.displayName,
            avatarInitials: message.author.avatarInitials,
            avatarUrl: message.author.avatarUrl,
          }}
          body={<RoamContentView bodyJson={message.bodyJson} text={messagePlainText(message)} />}
          editedLabel={message.editedAt ? editedLabel : undefined}
          grouped={grouped}
          id={message.id}
          timestampLabel={messageTime(message.createdAt, locale)}
        />
      </div>
    );
  };

  return (
    <div style={{ display: "flex", flex: 1, flexDirection: "column", minHeight: 0, position: "relative" }}>
      <div
        aria-label={listAriaLabel}
        data-mega-chat="message-list"
        data-virtualized={virtualize ? "true" : "false"}
        ref={scrollRef}
        role="log"
        style={{ flex: 1, minHeight: 280, overflow: "auto", paddingRight: MEGA_SPACING_TOKENS[8] }}
      >
        {virtualize ? (
          <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
            {virtualizer.getVirtualItems().map((row) => {
              const message = messages[row.index];
              if (!message) return null;
              return (
                <div
                  key={message.id}
                  style={{
                    left: 0,
                    minHeight: ROW_HEIGHT,
                    overflow: "visible",
                    position: "absolute",
                    right: 0,
                    top: row.start,
                  }}
                >
                  {renderRow(message, row.index)}
                </div>
              );
            })}
          </div>
        ) : (
          messages.map((message, index) => <div key={message.id}>{renderRow(message, index)}</div>)
        )}
      </div>
      {showJump ? (
        <button
          data-mega-chat="jump-to-latest"
          onClick={jumpToLatest}
          style={{
            background: MEGA_TOKENS.accent,
            border: "none",
            borderRadius: 999,
            bottom: MEGA_SPACING_TOKENS[8],
            color: MEGA_TOKENS.accentForeground,
            cursor: "pointer",
            padding: `${MEGA_SPACING_TOKENS[8]} calc(${MEGA_SPACING_TOKENS[8]} * 2)`,
            position: "absolute",
            right: MEGA_SPACING_TOKENS[8],
          }}
          type="button"
        >
          {jumpToLatestLabel}
        </button>
      ) : null}
    </div>
  );
}
