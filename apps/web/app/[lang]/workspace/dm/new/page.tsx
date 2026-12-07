"use client";

import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import type { Channel, WorkspaceUserPresence } from "@megaui/core";
import { MegaApiError, megaGet, megaPost, megaQueryKeys } from "@megaui/ui/query";
import { ShellAvatar, ShellIcon } from "@megaui/ui/shell";
import { MEGA_RADIUS_TOKENS, MEGA_SPACING_TOKENS, MEGA_TOKENS } from "@megaui/ui/tokens";

import { WorkspaceLoading } from "../../components/workspace-loading";
import { useTranslation } from "@/hooks/use-translation";

export default function NewDirectMessagePage() {
  const { locale, t } = useTranslation();
  const router = useRouter();
  const queryClient = useQueryClient();
  const workspaceBase = `/${locale}/workspace`;
  const [filterText, setFilterText] = useState("");
  const [error, setError] = useState<string | null>(null);

  const usersQuery = useQuery({
    queryKey: megaQueryKeys.users(),
    queryFn: () => megaGet<WorkspaceUserPresence[]>("users"),
  });

  const openDmMutation = useMutation({
    mutationFn: (userId: string) => megaPost<Channel>(["channels", "dm"], { userId }),
    onSuccess: (channel) => {
      void queryClient.invalidateQueries({ queryKey: megaQueryKeys.channels() });
      router.push(`${workspaceBase}/dm/${encodeURIComponent(channel.id)}`);
    },
    onError: (err) => {
      setError(
        err instanceof MegaApiError
          ? err.message
          : t.errors.mega.internal,
      );
    },
  });

  const candidates = useMemo(() => {
    const query = filterText.trim().toLowerCase();
    return (usersQuery.data ?? []).filter((member) => {
      if (member.isSelf) return false;
      if (!query) return true;
      return (
        member.displayName.toLowerCase().includes(query) ||
        member.username.toLowerCase().includes(query)
      );
    });
  }, [filterText, usersQuery.data]);

  const title = t.workspace.presence.dmTitle;
  const searchPlaceholder = t.workspace.presence.dmSearchPlaceholder;
  const emptyText = t.workspace.presence.dmEmpty;

  return (
    <main
      data-mega-chat="dm-new"
      style={{
        display: "flex",
        flexDirection: "column",
        gap: `calc(${MEGA_SPACING_TOKENS[6]} * 2)`,
        margin: "0 auto",
        maxWidth: 640,
        padding: `calc(${MEGA_SPACING_TOKENS[8]} * 3)`,
        width: "100%",
      }}
    >
      <div style={{ alignItems: "center", display: "flex", justifyContent: "space-between" }}>
        <div>
          <Link href={workspaceBase} style={{ color: MEGA_TOKENS.muted, fontSize: 13 }}>
            ← {t.workspace.nav.chat}
          </Link>
          <h1 style={{ fontSize: "1.35rem", fontWeight: 700, margin: "6px 0 0" }}>{title}</h1>
        </div>
      </div>

      {error ? (
        <div role="alert" style={{ color: MEGA_TOKENS.danger, fontSize: 13 }}>
          {error}
        </div>
      ) : null}

      <input
        aria-label={searchPlaceholder}
        data-mega-chat="dm-search"
        onChange={(event) => setFilterText(event.target.value)}
        placeholder={searchPlaceholder}
        style={{
          background: MEGA_TOKENS.bg,
          border: `1px solid ${MEGA_TOKENS.border}`,
          borderRadius: MEGA_RADIUS_TOKENS.md,
          color: MEGA_TOKENS.text,
          font: "inherit",
          padding: MEGA_SPACING_TOKENS[8],
        }}
        type="search"
        value={filterText}
      />

      {usersQuery.isPending ? (
        <WorkspaceLoading label={t.workspace.chat.loading} variant="rows" />
      ) : usersQuery.isError ? (
        <div role="alert" style={{ display: "flex", gap: MEGA_SPACING_TOKENS[8] }}>
          <span>{t.errors.mega.internal}</span>
          <button onClick={() => void usersQuery.refetch()} type="button">
            {t.workspace.chat.retry}
          </button>
        </div>
      ) : candidates.length === 0 ? (
        <p data-mega-chat="dm-empty" style={{ color: MEGA_TOKENS.muted }}>
          {emptyText}
        </p>
      ) : (
        <ul
          data-mega-chat="dm-user-list"
          style={{
            background: MEGA_TOKENS.bg,
            border: `1px solid ${MEGA_TOKENS.border}`,
            borderRadius: MEGA_RADIUS_TOKENS.md,
            display: "flex",
            flexDirection: "column",
            listStyle: "none",
            margin: 0,
            padding: 0,
          }}
        >
          {candidates.map((member, index) => (
            <li
              key={member.id}
              style={{
                borderTop: index === 0 ? 0 : `1px solid ${MEGA_TOKENS.border}`,
              }}
            >
              <button
                data-mega-chat="dm-user-option"
                data-user-id={member.id}
                disabled={openDmMutation.isPending}
                onClick={() => openDmMutation.mutate(member.id)}
                style={{
                  alignItems: "center",
                  background: "transparent",
                  border: 0,
                  color: MEGA_TOKENS.text,
                  cursor: "pointer",
                  display: "flex",
                  font: "inherit",
                  gap: MEGA_SPACING_TOKENS[8],
                  padding: `${MEGA_SPACING_TOKENS[8]} calc(${MEGA_SPACING_TOKENS[6]} * 2)`,
                  textAlign: "left",
                  width: "100%",
                }}
                type="button"
              >
                <span data-mega-presence="avatar-wrap">
                  <ShellAvatar
                    image={member.avatarUrl}
                    initials={member.avatarInitials}
                    size={26}
                  />
                  <span
                    data-mega-presence="status-dot"
                    data-status={member.online ? "online" : "offline"}
                  />
                </span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: "block", fontWeight: 600 }}>{member.displayName}</span>
                  <span style={{ color: MEGA_TOKENS.muted, fontSize: 12 }}>@{member.username}</span>
                </span>
                <ShellIcon aria-hidden="true" color={MEGA_TOKENS.muted} name="chat" size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
