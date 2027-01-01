"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import type { Channel, WorkspaceUserPresence } from "@megaui/core";
import { megaGet, megaPost, megaQueryKeys } from "@megaui/ui/query";
import { ShellAvatar, ShellIcon } from "@megaui/ui/shell";

import { useTranslation } from "@/hooks/use-translation";

const PANEL_STORAGE_KEY = "mega-online-users-open";
const HEARTBEAT_INTERVAL_MS = 15_000;

function sortPresenceUsers(
  users: readonly WorkspaceUserPresence[],
): WorkspaceUserPresence[] {
  return [...users].sort((left, right) => {
    if (left.isSelf !== right.isSelf) return left.isSelf ? -1 : 1;
    if (left.online !== right.online) return left.online ? -1 : 1;
    return left.displayName.localeCompare(right.displayName, undefined, {
      sensitivity: "base",
    });
  });
}

function sendOfflineSignal(): void {
  if (typeof window === "undefined" || typeof fetch !== "function") return;
  void fetch("/api/mega/presence/offline", {
    method: "POST",
    keepalive: true,
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  }).catch(() => undefined);
}

export function OnlineUsersPanel({ enabled, compact = false }: { enabled: boolean; compact?: boolean }) {
  const { locale, t } = useTranslation();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [normalOpen, setOpen] = useState(true);
  const [traceOpen, setTraceOpen] = useState(false);
  const open = compact ? traceOpen : normalOpen;
  const [pendingUserId, setPendingUserId] = useState<string | null>(null);
  const [dmError, setDmError] = useState<string | null>(null);
  const p = t.workspace.presence;

  const labels = {
    title: p.title,
    show: p.show,
    hide: p.hide,
    online: p.online,
    offline: p.offline,
    selfBadge: p.you,
    startChat: p.startChat,
    loading: p.loading,
    empty: p.empty,
    dmFailed: p.dmFailed,
  };

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const stored = window.localStorage.getItem(PANEL_STORAGE_KEY);
      if (stored === "false") {
        setOpen(false);
        return;
      }
      if (stored === "true") {
        setOpen(true);
        return;
      }
      if (typeof window.matchMedia === "function" && window.matchMedia("(max-width: 899px)").matches) {
        setOpen(false);
      }
    } catch {
      // Ignore storage access restrictions.
    }
  }, []);

  const toggleOpen = () => {
    if (compact) {
      setTraceOpen(previous => !previous);
      return;
    }
    setOpen((previous) => {
      const next = !previous;
      try {
        window.localStorage.setItem(PANEL_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage access restrictions.
      }
      return next;
    });
  };

  useEffect(() => {
    if (!enabled) return;
    let active = true;

    const sendHeartbeat = () => {
      void megaPost(["presence", "heartbeat"], {})
        .then(() => {
          if (active) {
            void queryClient.invalidateQueries({ queryKey: megaQueryKeys.users() });
          }
        })
        .catch(() => undefined);
    };

    sendHeartbeat();
    const timer = window.setInterval(sendHeartbeat, HEARTBEAT_INTERVAL_MS);

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        sendHeartbeat();
      }
    };
    const onPageHide = () => {
      sendOfflineSignal();
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [enabled, queryClient]);

  const usersQuery = useQuery({
    queryKey: megaQueryKeys.users(),
    queryFn: () => megaGet<WorkspaceUserPresence[]>("users"),
    enabled,
    refetchInterval: HEARTBEAT_INTERVAL_MS,
  });

  const startDmMutation = useMutation({
    mutationFn: (userId: string) => megaPost<Channel>(["channels", "dm"], { userId }),
    onMutate: (userId) => {
      setPendingUserId(userId);
      setDmError(null);
    },
    onSuccess: (channel) => {
      void queryClient.invalidateQueries({ queryKey: megaQueryKeys.channels() });
      router.push(`/${locale}/workspace/dm/${encodeURIComponent(channel.id)}`);
    },
    onError: () => {
      setDmError(labels.dmFailed);
    },
    onSettled: () => {
      setPendingUserId(null);
    },
  });

  const sortedUsers = useMemo(
    () => sortPresenceUsers(usersQuery.data ?? []),
    [usersQuery.data],
  );
  const onlineCount = sortedUsers.filter((member) => member.online).length;

  if (!open) {
    return (
      <aside aria-label={labels.title} data-mega-presence="collapsed-rail">
        <button
          aria-expanded="false"
          aria-label={labels.show}
          data-mega-presence="toggle"
          onClick={toggleOpen}
          title={labels.show}
          type="button"
        >
          <ShellIcon aria-hidden="true" name="users" size={14} />
        </button>
        <span data-mega-presence="count-badge" title={`${onlineCount} ${labels.online}`}>
          {onlineCount}
        </span>
      </aside>
    );
  }

  return (
    <aside aria-label={labels.title} data-mega-presence="panel">
      <header data-mega-presence="header">
        <div data-mega-presence="heading">
          <ShellIcon aria-hidden="true" name="users" size={14} />
          <span>{labels.title}</span>
          <span data-mega-presence="count-badge" title={`${onlineCount} ${labels.online}`}>
            {onlineCount}/{sortedUsers.length}
          </span>
        </div>
        <button
          aria-expanded="true"
          aria-label={labels.hide}
          data-mega-presence="toggle"
          onClick={toggleOpen}
          title={labels.hide}
          type="button"
        >
          <ShellIcon aria-hidden="true" name="panel-right" size={14} />
        </button>
      </header>
      {dmError ? (
        <p role="alert" style={{ color: "var(--mega-danger)", fontSize: 12, margin: "6px 10px 0" }}>
          {dmError}
        </p>
      ) : null}
      {usersQuery.isPending ? (
        <p data-mega-presence="loading" style={{ color: "var(--mega-muted)", fontSize: 12, margin: 12 }}>
          {labels.loading}
        </p>
      ) : sortedUsers.length === 0 ? (
        <p data-mega-presence="empty" style={{ color: "var(--mega-muted)", fontSize: 12, margin: 12 }}>
          {labels.empty}
        </p>
      ) : (
        <ul data-mega-presence="list">
          {sortedUsers.map((member) => {
            const statusText = member.online ? labels.online : labels.offline;
            const avatarContent = (
              <>
                <span data-mega-presence="avatar-wrap">
                  <ShellAvatar
                    image={member.avatarUrl}
                    initials={member.avatarInitials}
                    size={24}
                  />
                  <span
                    aria-label={statusText}
                    data-mega-presence="status-dot"
                    data-status={member.online ? "online" : "offline"}
                    title={statusText}
                  />
                </span>
                <span data-mega-presence="identity">
                  <span data-mega-presence="name-line">
                    <span data-mega-presence="name">{member.displayName}</span>
                    {member.isSelf ? (
                      <span data-mega-presence="self-badge">{labels.selfBadge}</span>
                    ) : null}
                  </span>
                  <span data-mega-presence="handle">
                    @{member.username} · {statusText}
                  </span>
                </span>
              </>
            );

            if (member.isSelf) {
              return (
                <li key={member.id}>
                  <div data-mega-presence="row" data-self="true">
                    {avatarContent}
                  </div>
                </li>
              );
            }

            return (
              <li key={member.id}>
                <button
                  aria-label={`${member.displayName} · ${statusText}`}
                  data-mega-presence="row"
                  data-self="false"
                  disabled={pendingUserId === member.id}
                  onClick={() => startDmMutation.mutate(member.id)}
                  title={labels.startChat}
                  type="button"
                >
                  {avatarContent}
                  <span data-mega-presence="chat-icon">
                    <ShellIcon aria-hidden="true" name="chat" size={12} />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}
