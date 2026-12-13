// megaui:apps/next-app/.../inbox/page.tsx@0ff3a9d
//
// Diff vs upstream (GC-03 / WA-16): lean list + pane; consumes WA-05 paginated
// EngineNotification envelope (not core Notification); quick reply via issue/CL BFF.
"use client";

import { WorkspaceLoading } from "../components/workspace-loading";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { NotificationListItem } from "@megaui/ui/composites";
import { MegaApiError, megaGet, megaPost, megaQueryKeys } from "@megaui/ui/query";
import { MEGA_SPACING_TOKENS } from "@megaui/ui/tokens";

import { useTranslation } from "@/hooks/use-translation";
import { hrefFor, inboxSummary, type EngineNotification, type NotificationPage } from "@/lib/inbox-notifications";
import { BrowserNotificationControl } from "../components/browser-notification-control";

type UnreadCount = { count: number };
type FilterMode = "all" | "unread";

function entityNumberFrom(notification: EngineNotification): number | undefined {
  const fromId = Number(notification.entityId);
  if (Number.isInteger(fromId) && fromId > 0) return fromId;
  const match = notification.url.match(/\/(?:issues|cls)\/(\d+)/);
  return match ? Number(match[1]) : undefined;
}

function openLabelFor(
  notification: EngineNotification,
  openLabels: Record<string, string | undefined>,
): string {
  const fallback = openLabels.issue ?? "Open";
  if (notification.entityType === "doc" || notification.entityType === "doc_comment") {
    return openLabels.doc ?? openLabels.mention ?? fallback;
  }
  if (notification.entityType === "cl" || notification.entityType === "cl_comment") {
    return openLabels.review ?? fallback;
  }
  if (notification.entityType === "chat_message") {
    return notification.kind === "dm"
      ? (openLabels.dm ?? openLabels.mention ?? fallback)
      : (openLabels.mention ?? openLabels.invite ?? fallback);
  }
  return openLabels[notification.kind] ?? fallback;
}

export default function InboxPage() {
  const { locale, t } = useTranslation();
  const queryClient = useQueryClient();
  const inbox = t.workspace.inbox;
  const workspaceBase = `/${locale}/workspace`;
  const [filter, setFilter] = useState<FilterMode>("all");
  const [selectedSnapshot, setSelectedSnapshot] = useState<EngineNotification | null>(null);
  const [reply, setReply] = useState("");
  const [toast, setToast] = useState<string | null>(null);

  const listQuery = useQuery({
    queryKey: megaQueryKeys.notifications(filter === "unread" ? { unreadOnly: true } : undefined),
    queryFn: () =>
      megaGet<NotificationPage>(
        "notifications",
        filter === "unread" ? { filter: JSON.stringify({ unreadOnly: true }) } : undefined,
      ),
  });

  const unreadQuery = useQuery({
    queryKey: megaQueryKeys.notificationUnreadCount(),
    queryFn: () => megaGet<UnreadCount>(["notifications", "unread-count"]),
    refetchInterval: 15_000,
  });

  const items = listQuery.data?.items ?? [];
  // Keep the detail visible when marking an item read removes it from the unread filter.
  const selected = items.find((item) => item.id === selectedSnapshot?.id) ?? selectedSnapshot;

  const invalidateInbox = () => {
    void queryClient.invalidateQueries({ queryKey: ["mega", "notifications"] });
    void queryClient.invalidateQueries({ queryKey: megaQueryKeys.notificationUnreadCount() });
  };

  const markReadMutation = useMutation({
    mutationFn: (id: string) => megaPost(["notifications", id, "read"]),
    onSuccess: (_result, id) => {
      setSelectedSnapshot((current) => current?.id === id ? { ...current, readAt: current.readAt ?? new Date().toISOString() } : current);
      invalidateInbox();
    },
  });

  const markAllMutation = useMutation({
    mutationFn: () => megaPost(["notifications", "mark-all-read"]),
    onSuccess: () => invalidateInbox(),
    onError: () => setToast(inbox.rail.markAllReadError),
  });

  const replyMutation = useMutation({
    mutationFn: async () => {
      if (!selected) throw new Error("no selection");
      const body = reply.trim();
      if (!body) throw new Error("empty");
      const entityNumber = entityNumberFrom(selected);
      if (selected.entityType === "issue" && entityNumber) {
        return megaPost(["issues", String(entityNumber), "comments"], { body });
      }
      if (selected.entityType === "cl" && entityNumber) {
        return megaPost(["cls", String(entityNumber), "comments"], { body });
      }
      throw new MegaApiError(400, "MEGA_BAD_REQUEST", `Unsupported quick-reply target ${selected.entityType}`);
    },
    onSuccess: () => {
      setReply("");
      setToast(inbox.pane.quickReply.sent);
      if (selected && !selected.readAt) markReadMutation.mutate(selected.id);
    },
    onError: () => setToast(inbox.pane.quickReply.failed),
  });

  if (listQuery.isPending) {
    return (
      <main aria-busy="true" data-mega-inbox="page">
        <WorkspaceLoading label={inbox.loading} variant="page" />
      </main>
    );
  }

  if (listQuery.isError) {
    return (
      <main data-mega-inbox="page">
        <div role="alert" style={{ display: "flex", gap: MEGA_SPACING_TOKENS[8], padding: `calc(${MEGA_SPACING_TOKENS[8]} * 3)` }}>
          <p style={{ margin: 0 }}>{inbox.error}</p>
          <button data-mega-inbox="retry" onClick={() => void listQuery.refetch()} type="button">
            {inbox.retry}
          </button>
        </div>
      </main>
    );
  }

  const unreadCount = unreadQuery.data?.count ?? 0;
  const toastIsError =
    toast === inbox.error || toast === inbox.rail.markAllReadError || toast === inbox.pane.quickReply.failed;

  return (
    <main data-mega-inbox="page">
      <header data-mega-inbox="chrome">
        <div>
          <h1>{inbox.rail.title}</h1>
          <span data-mega-inbox="unread-count">{inbox.list.unreadSummary.replace("{count}", String(unreadCount))}</span>
        </div>
        <div data-mega-inbox="filters">
          <button data-mega-inbox="filter-all" data-active={filter === "all" ? "true" : "false"} onClick={() => setFilter("all")} type="button">
            {inbox.rail.all}
          </button>
          <button data-mega-inbox="filter-unread" data-active={filter === "unread" ? "true" : "false"} onClick={() => setFilter("unread")} type="button">
            {inbox.list.unreadOnly}
          </button>
          <span style={{ flex: 1 }} />
          <BrowserNotificationControl location="inbox" />
          <button data-mega-inbox="mark-all-read" disabled={markAllMutation.isPending} onClick={() => markAllMutation.mutate()} type="button">
            {inbox.rail.markAllRead}
          </button>
        </div>
      </header>
      <div data-mega-inbox="board">
      <section>
        {items.length === 0 ? (
          <p data-mega-inbox="empty">{filter === "unread" ? inbox.list.emptyUnread : inbox.list.empty}</p>
        ) : (
          <ul aria-label={inbox.list.listAriaLabel} data-mega-inbox="list">
            {items.map((item) => {
              const kind = (inbox.pane.kindTitles as Record<string, string>)[item.kind] ?? inbox.list.notification;
              const isSelected = selected?.id === item.id;
              return (
                <li data-mega-inbox="row" data-read={item.readAt ? "true" : "false"} data-selected={isSelected ? "true" : "false"} key={item.id}>
                  <NotificationListItem
                    buttonProps={{ "aria-pressed": isSelected }}
                    id={item.id}
                    onSelect={() => {
                      setSelectedSnapshot(item);
                      setReply("");
                      setToast(null);
                      if (!item.readAt) markReadMutation.mutate(item.id);
                    }}
                    read={Boolean(item.readAt)}
                    timestampLabel={`${kind} · ${item.readAt ? inbox.list.read : inbox.list.unread} · ${new Date(item.createdAt).toLocaleString(locale)}`}
                    title={inboxSummary(item, inbox.browserNotify.image)}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section data-mega-inbox="pane">
        {toast ? (
          <div
            data-mega-inbox="toast"
            data-mega-toast={toastIsError ? "error" : "success"}
            role="status"
          >
            {toast}
          </div>
        ) : null}
        {!selected ? (
          <p data-mega-inbox="pane-empty">{inbox.pane.emptySelection}</p>
        ) : (
          <div data-mega-inbox="pane-body">
            <header data-mega-inbox="pane-header">
              <div data-mega-inbox="pane-meta">
                <span data-mega-inbox="pane-kind">{(inbox.pane.kindTitles as Record<string, string>)[selected.kind] ?? inbox.list.notification}</span>
                <time data-mega-inbox="pane-time" dateTime={selected.createdAt}>{new Date(selected.createdAt).toLocaleString(locale)}</time>
              </div>
              <h2 data-mega-inbox="pane-title">
                <Link
                  data-mega-inbox="pane-open"
                  href={hrefFor(selected, workspaceBase)}
                  onClick={() => {
                    if (!selected.readAt) markReadMutation.mutate(selected.id);
                  }}
                  title={openLabelFor(selected, inbox.pane.open as Record<string, string>)}
                >
                  {inboxSummary(selected, inbox.browserNotify.image)}
                </Link>
              </h2>
            </header>
            {(selected.entityType === "issue" || selected.entityType === "cl") && entityNumberFrom(selected) ? (
              <form
                data-mega-inbox="quick-reply"
                onSubmit={(event) => {
                  event.preventDefault();
                  replyMutation.mutate();
                }}
              >
                <input
                  data-mega-inbox="quick-reply-input"
                  aria-label={inbox.pane.quickReply.placeholder}
                  onChange={(event) => setReply(event.target.value)}
                  placeholder={inbox.pane.quickReply.placeholder}
                  value={reply}
                />
                <button data-mega-inbox="quick-reply-send" disabled={!reply.trim() || replyMutation.isPending} type="submit">
                  {inbox.pane.quickReply.sendAriaLabel}
                </button>
              </form>
            ) : null}
          </div>
        )}
      </section>
      </div>
    </main>
  );
}
