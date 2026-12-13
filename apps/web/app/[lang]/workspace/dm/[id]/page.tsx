// megaui:apps/next-app/.../dm/[username]/page.tsx@0ff3a9d
//
// Diff vs upstream (GC-03 / WA-14 / RT-09): resolve DM by participant
// username; collection-room hints plus polling fallback.
"use client";

import { WorkspaceLoading } from "../../components/workspace-loading";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";

import type { Channel, ChatMessage, DirectMessageChannel, WorkspaceUserPresence } from "@megaui/core";
import { megaGet, megaPost, megaQueryKeys } from "@megaui/ui/query";
import { MEGA_RADIUS_TOKENS, MEGA_SPACING_TOKENS, MEGA_TOKENS } from "@megaui/ui/tokens";

import { ChatComposer } from "../../channels/components/chat-composer";
import { MessageList } from "../../channels/components/message-list";
import { useChatCollectionSync } from "../../channels/hooks/use-chat-collection-sync";
import { useTranslation } from "@/hooks/use-translation";
import { authClient } from "@/lib/auth-client";
import { selfDisplayName } from "@/lib/self-display-name";

export default function DmPage() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const { locale, t } = useTranslation();
  const queryClient = useQueryClient();
  const { data: session } = authClient.useSession();
  const chat = t.workspace.chat;
  const dmText = chat.dm;
  const workspaceBase = `/${locale}/workspace`;
  const idOrHandle = decodeURIComponent(params?.id ?? "");
  const targetMessageId = searchParams?.get("message") ?? null;
  const [toast, setToast] = useState<{ tone: "success" | "error"; message: string } | null>(null);
  const [resolvedDm, setResolvedDm] = useState<DirectMessageChannel | null>(null);
  const attemptedPeerIdsRef = useRef<Set<string>>(new Set());
  const markedReadKeyRef = useRef<string | null>(null);

  const channelsQuery = useQuery({
    queryKey: megaQueryKeys.channels(),
    queryFn: () => megaGet<Channel[]>("channels"),
  });

  const existingChannel = useMemo(() => {
    const normalized = idOrHandle.toLowerCase();
    return channelsQuery.data?.find(
      (item): item is DirectMessageChannel =>
        item.kind === "dm" &&
        (item.id === idOrHandle ||
          item.participant.id === idOrHandle ||
          item.participant.username.toLowerCase() === normalized),
    );
  }, [channelsQuery.data, idOrHandle]);

  const channel = existingChannel ?? resolvedDm ?? undefined;

  const needsAutoCreateLookup = Boolean(
    idOrHandle &&
      idOrHandle !== "new" &&
      channelsQuery.isSuccess &&
      !channel,
  );

  const usersQuery = useQuery({
    queryKey: megaQueryKeys.users(),
    queryFn: () => megaGet<WorkspaceUserPresence[]>("users"),
    enabled: needsAutoCreateLookup,
  });

  const matchedPeer = useMemo(() => {
    if (!needsAutoCreateLookup || !usersQuery.data) return undefined;
    const normalized = idOrHandle.toLowerCase();
    return usersQuery.data.find(
      (member) =>
        !member.isSelf &&
        (member.id === idOrHandle || member.username.toLowerCase() === normalized),
    );
  }, [idOrHandle, needsAutoCreateLookup, usersQuery.data]);

  const openDmMutation = useMutation({
    mutationFn: (userId: string) =>
      megaPost<DirectMessageChannel>(["channels", "dm"], { userId }),
    onSuccess: (created) => {
      setResolvedDm(created);
      void queryClient.invalidateQueries({ queryKey: megaQueryKeys.channels() });
    },
    onError: () => setToast({ tone: "error", message: chat.sendError }),
  });

  useEffect(() => {
    if (!matchedPeer || openDmMutation.isPending) return;
    if (attemptedPeerIdsRef.current.has(matchedPeer.id)) return;
    attemptedPeerIdsRef.current.add(matchedPeer.id);
    openDmMutation.mutate(matchedPeer.id);
  }, [matchedPeer, openDmMutation]);

  const channelId = channel?.id ?? "";
  const selfUserId = session?.user?.id;
  const { refetchInterval } = useChatCollectionSync({
    channelId,
    enabled: Boolean(channelId),
    // FSL-183: the optimistic author name reads the own name only through `selfDisplayName`.
    localUser: selfUserId ? { id: selfUserId, name: selfDisplayName(session?.user) ?? undefined } : undefined,
  });

  const messagesQuery = useQuery({
    queryKey: megaQueryKeys.channelMessages(channelId),
    queryFn: () => megaGet<ChatMessage[]>(["channels", channelId, "messages"]),
    enabled: Boolean(channelId),
    refetchInterval,
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: megaQueryKeys.channelMessages(channelId) });
    void queryClient.invalidateQueries({ queryKey: megaQueryKeys.channels() });
  };

  const sendMutation = useMutation({
    mutationFn: (payload: { body: string; bodyJson?: string }) =>
      megaPost<ChatMessage>(["channels", channelId, "messages"], payload),
    onSuccess: () => invalidate(),
    onError: () => setToast({ tone: "error", message: chat.sendError }),
  });

  const reactionMutation = useMutation({
    mutationFn: ({ messageId, emoji }: { messageId: string; emoji: string }) =>
      megaPost<ChatMessage>(["chat-messages", messageId, "reactions"], { emoji }),
    onSuccess: () => invalidate(),
    onError: () => setToast({ tone: "error", message: chat.reactionError }),
  });

  const editMutation = useMutation({
    mutationFn: ({ messageId, body, bodyJson }: { messageId: string; body: string; bodyJson?: string }) =>
      megaPost<ChatMessage>(["chat-messages", messageId, "edit"], { body, bodyJson }),
    onSuccess: () => invalidate(),
    onError: () => setToast({ tone: "error", message: chat.editError }),
  });

  useEffect(() => {
    if (!channelId || !channel) return;
    const unread = channel.unreadCount > 0 || channel.mentionCount > 0;
    if (!unread) return;
    const lastMessageId = messagesQuery.data?.at(-1)?.id ?? "latest";
    const key = `${channelId}:${lastMessageId}`;
    if (markedReadKeyRef.current === key) return;
    markedReadKeyRef.current = key;
    void megaPost(["channels", channelId, "read"], {})
      .then(() => queryClient.invalidateQueries({ queryKey: megaQueryKeys.channels() }))
      .catch(() => undefined);
  }, [channel, channelId, messagesQuery.data, queryClient]);

  useEffect(() => {
    if (!targetMessageId || !messagesQuery.isSuccess) return;
    const el = document.querySelector(`[data-message-id="${CSS.escape(targetMessageId)}"]`);
    if (!(el instanceof HTMLElement)) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.setAttribute("data-mega-highlighted", "true");
    const timer = window.setTimeout(() => {
      el.removeAttribute("data-mega-highlighted");
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [messagesQuery.data, messagesQuery.isSuccess, targetMessageId]);

  if (channelsQuery.isError || messagesQuery.isError || (needsAutoCreateLookup && (usersQuery.isError || openDmMutation.isError))) {
    return (
      <main data-mega-chat="dm">
        <div role="alert" style={{ display: "flex", gap: MEGA_SPACING_TOKENS[8], padding: `calc(${MEGA_SPACING_TOKENS[8]} * 3)` }}>
          <p style={{ margin: 0 }}>{dmText.notFound}</p>
          <button
            data-mega-chat="retry"
            onClick={() => {
              void channelsQuery.refetch();
              if (channelId) void messagesQuery.refetch();
              if (needsAutoCreateLookup) void usersQuery.refetch();
            }}
            type="button"
          >
            {chat.retry}
          </button>
        </div>
      </main>
    );
  }

  const resolvingDm =
    channelsQuery.isPending ||
    (channelId && messagesQuery.isPending) ||
    (needsAutoCreateLookup && (usersQuery.isPending || Boolean(matchedPeer && (openDmMutation.isPending || !channel))));

  if (resolvingDm) {
    return (
      <main aria-busy="true" data-mega-chat="dm">
        <WorkspaceLoading label={chat.loading} variant="page" />
      </main>
    );
  }

  if (!idOrHandle || !channel) {
    return (
      <main data-mega-chat="dm">
        <div data-mega-chat="not-found" role="alert" style={{ padding: `calc(${MEGA_SPACING_TOKENS[8]} * 4)` }}>
          <h1 style={{ fontWeight: 700, margin: 0 }}>{dmText.notFound}</h1>
          <Link href={`${workspaceBase}/dm/new`}>{t.workspace.nav.newChat}</Link>
        </div>
      </main>
    );
  }

  const peer = channel!.participant;

  return (
    <main
      data-mega-chat="dm"
      style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 480, padding: `calc(${MEGA_SPACING_TOKENS[8]} * 2)` }}
    >
      {toast ? (
        <div
          data-mega-chat="toast"
          data-mega-toast={toast.tone}
          role="status"
          style={{
            background: toast.tone === "error" ? MEGA_TOKENS.danger : MEGA_TOKENS.success,
            borderRadius: MEGA_RADIUS_TOKENS.md,
            color: MEGA_TOKENS.accentForeground,
            marginBottom: MEGA_SPACING_TOKENS[8],
            padding: MEGA_SPACING_TOKENS[8],
          }}
        >
          {toast.message}
        </div>
      ) : null}

      <header style={{ borderBottom: `1px solid ${MEGA_TOKENS.border}`, paddingBottom: MEGA_SPACING_TOKENS[8] }}>
        <h1 data-mega-chat="dm-title" style={{ fontSize: "1.2rem", fontWeight: 700, margin: 0 }}>
          {peer.displayName}
        </h1>
        <p style={{ color: MEGA_TOKENS.muted, margin: 0 }}>@{peer.username}</p>
      </header>

      <MessageList
        cancelEditLabel={chat.list.cancelEdit}
        editedLabel={chat.list.edited}
        editLabel={chat.list.edit}
        jumpToLatestLabel={chat.list.jumpToLatest}
        listAriaLabel={chat.list.listAriaLabel}
        messages={messagesQuery.data ?? []}
        onEdit={(messageId, body, bodyJson) => editMutation.mutateAsync({ messageId, body, bodyJson })}
        onReaction={(messageId, emoji) => reactionMutation.mutate({ messageId, emoji })}
        reactionAddLabel={chat.list.addReaction}
        saveEditLabel={chat.list.saveEdit}
        selfUserId={selfUserId}
        threadRepliesLabel={(count) => chat.list.threadReplies.replace("{count}", String(count))}
      />

      <ChatComposer
        disabled={sendMutation.isPending}
        hint={chat.composer.sendHint}
        onSend={async (body, bodyJson) => {
          await sendMutation.mutateAsync({ body, bodyJson });
        }}
        placeholder={dmText.placeholder.replace("{name}", peer.displayName)}
        sendAriaLabel={chat.composer.sendAriaLabel}
      />
    </main>
  );
}
