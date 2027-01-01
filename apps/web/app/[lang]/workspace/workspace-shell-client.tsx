// megaui:apps/next-app/app/[lang]/workspace/workspace-shell-client.tsx@0ff3a9d
//
// Diff vs upstream (GC-03 / WA-07):
// - Wires `@megaui/ui/shell` composition (rail + palette as props).
// - Palette maps BFF search hits to PaletteResultGroup[].
// - SEARCH_CJK_SCALE_EXCEEDED sets palette labels.error to the i18n key text.
"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useCallback, useEffect, useState } from "react";

import type { Channel, CL, WorkspaceUserPresence } from "@megaui/core";
import { isOpenCLState } from "@megaui/core";
import { megaGet, megaQueryKeys, MegaApiError } from "@megaui/ui/query";
import {
  CLFavoriteRedirectContext,
  deriveFavorite,
  getInitials,
  MEGA_COMMAND_OPEN_EVENT,
  useFavorites,
  WorkspaceRail,
  WorkspaceShellClient as UiWorkspaceShellClient,
  type PaletteResultGroup,
  type PaletteSearchState,
  type RailChannel,
  type WorkspaceRailCountsProps,
  type WorkspaceRailLinkProps,
} from "@megaui/ui/shell";

import { OnlineUsersPanel } from "./components/online-users-panel";
import { WorkspaceSessionLoading } from "./components/workspace-loading";
import { accountAvatarName } from "@/app/[lang]/workspace/account-avatar-name";
import { showSystemAdminEntry } from "@/app/[lang]/workspace/admin/entry";
import { AccountMenu } from "@/app/[lang]/workspace/account-menu";
import { useTranslation } from "@/hooks/use-translation";
import { useInboxBrowserNotifications } from "@/hooks/use-inbox-browser-notifications";
import { authClient } from "@/lib/auth-client";
import { resolvedMegaTheme } from "@/lib/mega-settings/model";
import { useMegaSettingsOptional } from "@/lib/mega-settings/provider";
import { selfDisplayName } from "@/lib/self-display-name";
import { useSiteName } from "@/lib/site-name-context";
import type { WorkspaceSearchResults } from "@/lib/adapter/search-workspace";

interface UnreadCountResponse {
  count: number;
}

export function sessionDisplayName(
  name: string | null | undefined,
  email: string | null | undefined,
  fallback: string,
): string {
  const normalizedName = name?.trim();
  if (normalizedName) return normalizedName;
  const emailLocalPart = email?.split("@", 1)[0]?.trim();
  return emailLocalPart || fallback;
}

function NextWorkspaceLink({ children, href, ...props }: WorkspaceRailLinkProps) {
  return (
    <Link {...props} href={href} prefetch>
      {children}
    </Link>
  );
}

function renderWorkspaceLink(props: WorkspaceRailLinkProps) {
  return <NextWorkspaceLink {...props} />;
}

// Most rail targets redirect a guest to sign-in. Prefetching them would keep those
// redirects in the router cache after the guest signs in.
function renderGuestLink({ children, href, ...props }: WorkspaceRailLinkProps) {
  return (
    <Link {...props} href={href} prefetch={false}>
      {children}
    </Link>
  );
}

function mapSearchToGroups(
  data: WorkspaceSearchResults,
  workspaceBase: string,
  groupLabels: { issues: string; cls: string; docs: string },
): PaletteResultGroup[] {
  const groups: PaletteResultGroup[] = [];
  if (data.issues.length > 0) {
    groups.push({
      heading: groupLabels.issues,
      items: data.issues.map((issue) => ({
        key: `issue-${issue.id}`,
        href: `${workspaceBase}/issues/${issue.publicId ?? issue.number}`,
        icon: "bug" as const,
        label: `${issue.publicId ?? `#${issue.number}`} ${issue.title}`,
        value: `issue-${issue.number}`,
      })),
    });
  }
  if (data.cls.length > 0) {
    groups.push({
      heading: groupLabels.cls,
      items: data.cls.map((cl) => ({
        key: `cl-${cl.id}`,
        href: `${workspaceBase}/cls/${cl.publicId}`,
        icon: "git-pull" as const,
        label: `${cl.publicId} ${cl.title}`,
        value: `cl-${cl.publicId}`,
      })),
    });
  }
  if (data.docs.length > 0) {
    groups.push({
      heading: groupLabels.docs,
      items: data.docs.map((doc) => ({
        key: `doc-${doc.id}`,
        href: `${workspaceBase}/docs/${doc.id}`,
        icon: "file" as const,
        label: doc.title,
        value: `doc-${doc.id}`,
      })),
    });
  }
  return groups;
}

const searchErrorListeners = new Set<(code: string | null) => void>();

function notifySearchError(code: string | null): void {
  for (const listener of searchErrorListeners) listener(code);
}

function useWorkspaceSearchResults(query: string): PaletteSearchState {
  const { locale, t } = useTranslation();
  const { data: session } = authClient.useSession();
  const workspaceBase = `/${locale}/workspace`;
  // Search needs a session; for a guest the palette only navigates.
  const enabled = query.length > 0 && Boolean(session?.user);
  const searchQuery = useQuery({
    queryKey: megaQueryKeys.search(query),
    queryFn: async () => {
      const params = new URLSearchParams({ q: query });
      const response = await fetch(`/api/mega/search?${params.toString()}`, {
        credentials: "same-origin",
        headers: { Accept: "application/json" },
      });
      const payload: unknown = await response.json().catch(() => undefined);
      const code =
        payload &&
        typeof payload === "object" &&
        "error" in payload &&
        payload.error &&
        typeof payload.error === "object" &&
        "code" in payload.error
          ? String((payload.error as { code: unknown }).code)
          : null;
      if (code === "SEARCH_CJK_SCALE_EXCEEDED") {
        notifySearchError(code);
        throw new MegaApiError(503, code, t.errors.search.cjkScaleExceeded);
      }
      notifySearchError(null);
      if (!response.ok) {
        throw new MegaApiError(response.status, code ?? "MEGA_REQUEST_FAILED", "Search failed");
      }
      if (
        !payload ||
        typeof payload !== "object" ||
        !("data" in payload)
      ) {
        throw new MegaApiError(response.status, "MEGA_INVALID_RESPONSE", "Search failed");
      }
      return (payload as { data: WorkspaceSearchResults }).data;
    },
    enabled,
    retry: false,
  });

  if (!enabled) return { state: "idle" };
  if (searchQuery.isPending) return { state: "loading" };
  if (searchQuery.isError) return { state: "error" };
  return {
    state: "success",
    groups: mapSearchToGroups(searchQuery.data, workspaceBase, {
      issues: t.workspace.palette.groups.issues,
      cls: t.workspace.palette.groups.cls,
      docs: t.workspace.palette.groups.docs,
    }),
  };
}

function toRailChannels(
  channels: readonly Channel[],
  onlineUserIds: ReadonlySet<string>,
): RailChannel[] {
  return channels.map((channel) => {
    if (channel.kind === "dm") {
      const hasPresenceData = onlineUserIds.size > 0;
      return {
        kind: "dm" as const,
        id: channel.id,
        name: channel.name,
        unreadCount: channel.unreadCount,
        mentionCount: channel.mentionCount,
        participant: {
          username: channel.participant.username,
          displayName: channel.participant.displayName,
          avatarUrl: channel.participant.avatarUrl,
          avatarInitials: channel.participant.avatarInitials,
          ...(hasPresenceData
            ? { status: onlineUserIds.has(channel.participant.id) ? "online" : "offline" }
            : {}),
        },
      };
    }
    return {
      kind: "channel" as const,
      id: channel.id,
      name: channel.name,
      unreadCount: channel.unreadCount,
      mentionCount: channel.mentionCount,
    };
  });
}

export function WorkspaceShellClient({ children, siteName }: { children: ReactNode; siteName?: string }) {
  const pathname = usePathname() ?? "";
  const router = useRouter();
  const { locale, t } = useTranslation();
  const contextSiteName = useSiteName();
  const resolvedSiteName = siteName?.trim() || contextSiteName;
  const { data: session, isPending: userLoading } = authClient.useSession();
  const megaSettings = useMegaSettingsOptional();
  const workspaceBase = `/${locale}/workspace`;
  const activeThemeMode = resolvedMegaTheme(megaSettings?.settings.mode ?? "light");
  const handleToggleTheme = useCallback(() => {
    megaSettings?.updateSettings({ mode: activeThemeMode === "dark" ? "light" : "dark" });
  }, [activeThemeMode, megaSettings]);
  const [searchErrorCode, setSearchErrorCode] = useState<string | null>(null);

  useEffect(() => {
    searchErrorListeners.add(setSearchErrorCode);
    return () => {
      searchErrorListeners.delete(setSearchErrorCode);
    };
  }, []);

  const sessionReady = !userLoading;
  const isAuthenticated = Boolean(session?.user);
  const railQueriesEnabled = sessionReady && isAuthenticated;
  // Guests may open these pages; the middleware allows the same paths.
  const isPublicWorkspaceRoute =
    pathname === `${workspaceBase}/traces` ||
    pathname.startsWith(`${workspaceBase}/traces/`) ||
    pathname.startsWith(`${workspaceBase}/sessions/`) ||
    pathname === `${workspaceBase}/images` ||
    pathname === `${workspaceBase}/images/`;
  useInboxBrowserNotifications({
    enabled: railQueriesEnabled, userId: session?.user?.id, siteName: resolvedSiteName, workspaceBase,
    kindTitles: t.workspace.inbox.pane.kindTitles, labels: t.workspace.inbox.browserNotify,
    onNavigate: (href) => router.push(href),
  });
  const adminMeQuery = useQuery({
    queryKey: ["system-admin-me"],
    queryFn: () => megaGet<{
      systemAdmin: boolean;
      mega2CodeAdminStatus?: "unavailable";
    }>("/system-admin/me"),
    enabled: railQueriesEnabled,
  });

  const inboxQuery = useQuery({
    queryKey: megaQueryKeys.notificationUnreadCount(),
    queryFn: () => megaGet<UnreadCountResponse>(["notifications", "unread-count"]),
    enabled: railQueriesEnabled,
    refetchInterval: 15_000,
    refetchIntervalInBackground: true,
  });
  const clsQuery = useQuery({
    queryKey: megaQueryKeys.cls(),
    queryFn: () => megaGet<CL[]>("cls"),
    enabled: railQueriesEnabled,
  });
  const { favorites, resolveCL, toggle, remove } = useFavorites(clsQuery.data, t.workspace.nav.items.cls);
  const channelsQuery = useQuery({
    queryKey: megaQueryKeys.channels(),
    queryFn: () => megaGet<Channel[]>("channels"),
    enabled: railQueriesEnabled,
  });
  const usersQuery = useQuery({
    queryKey: megaQueryKeys.users(),
    queryFn: () => megaGet<WorkspaceUserPresence[]>("users"),
    enabled: railQueriesEnabled,
  });
  const profilePrefsQuery = useQuery({
    queryKey: ["mega", "profile-prefs"],
    queryFn: () => megaGet<{ username?: string }>("profile-prefs"),
    enabled: railQueriesEnabled,
  });

  // A guest's rail queries are disabled and would stay pending forever.
  const countsProps: WorkspaceRailCountsProps = !isAuthenticated
    ? { countsState: "success", inboxUnreadCount: 0, openClCount: 0 }
    : inboxQuery.isPending || clsQuery.isPending
      ? { countsState: "loading" }
      : inboxQuery.isError || clsQuery.isError
        ? {
            countsState: "error",
            onCountsRetry: () => {
              if (inboxQuery.isError) void inboxQuery.refetch();
              if (clsQuery.isError) void clsQuery.refetch();
            },
          }
        : {
            countsState: "success",
            inboxUnreadCount: inboxQuery.data?.count ?? 0,
            openClCount: (clsQuery.data ?? []).filter((cl) => isOpenCLState(cl.state)).length,
          };

  const nav = t.workspace.nav;
  const palette = t.workspace.palette;
  // FSL-182: the own name is read only through `selfDisplayName` (Feishu projection
  // `displayName`, legacy `name`); the formatting and fallback are unchanged.
  const displayName = sessionDisplayName(
    selfDisplayName(session?.user),
    undefined,
    profilePrefsQuery.data?.username ?? nav.currentUser,
  );
  const visibleFavorites = isAuthenticated ? favorites : [];
  const favorite = isAuthenticated ? deriveFavorite(pathname, workspaceBase, nav.items) : undefined;
  const favoriteActive = favorite
    ? visibleFavorites.some((entry) => entry.href === favorite.href)
    : false;

  const onSearch = useCallback(() => {
    window.dispatchEvent(new Event(MEGA_COMMAND_OPEN_EVENT));
  }, []);

  const railCommon = {
    ...countsProps,
    currentUser: {
      displayName,
      imageUrl: session?.user?.image,
      initials: getInitials(displayName),
    },
    favoriteActive,
    favorites: visibleFavorites,
    labels: {
      addChannel: nav.addChannel,
      addChat: nav.addChat,
      addFavorite: nav.addFavorite,
      ariaLabel: nav.ariaLabel,
      channels: nav.channels,
      chat: nav.chat,
      countsError: nav.countsError,
      currentUser: nav.currentUser,
      openProfile: nav.openProfile,
      favorites: nav.favorites,
      favoritesEmpty: nav.favoritesEmpty,
      removeFavorite: nav.removeFavorite,
      items: nav.items,
      loadError: nav.loadError,
      loading: nav.loading,
      mentions: nav.mentions,
      newChannel: nav.newChannel,
      newChat: nav.newChat,
      noChannels: nav.noChannels,
      noChats: nav.noChats,
      openChangeLists: nav.openChangeLists,
      presence: nav.presence,
      retry: nav.retry,
      search: nav.search,
      searchAriaLabel: nav.searchAriaLabel,
      unread: nav.unread,
      userLoading: nav.userLoading,
    },
    onRemoveFavorite: isAuthenticated ? remove : undefined,
    onSearch,
    onToggleFavorite: isAuthenticated && favorite ? () => toggle(favorite) : undefined,
    pathname,
    renderLink: isAuthenticated ? renderWorkspaceLink : renderGuestLink,
    userLoading,
    workspaceBase,
    workspaceName: resolvedSiteName,
    themeMode: activeThemeMode,
    onToggleTheme: handleToggleTheme,
    themeToggleLabel: `${t.workspace.settings.appearance.theme}: ${
      activeThemeMode === "dark"
        ? t.workspace.settings.appearance.modeLight
        : t.workspace.settings.appearance.modeDark
    }`,
    settingsHref: `${workspaceBase}/settings`,
    settingsLabel: t.common.settings,
    settingsActive: pathname === `${workspaceBase}/settings` || pathname.startsWith(`${workspaceBase}/settings/`),
    accountMenu: userLoading ? undefined : !isAuthenticated ? (
      <Link
        data-mega-shell="rail-signin"
        href={`/${locale}/signin`}
        style={{ color: "inherit", flex: 1, fontSize: "calc(var(--mega-density-font-size) - 1.5px)", fontWeight: 600, minWidth: 0, textDecoration: "none" }}
      >
        {t.auth.signin.submit}
      </Link>
    ) : (
      <AccountMenu
        displayName={displayName}
        imageUrl={session?.user?.image}
        initials={accountAvatarName(displayName)}
        settingsHref={`${workspaceBase}/settings`}
        adminHref={showSystemAdminEntry(adminMeQuery.data) ? `${workspaceBase}/admin` : undefined}
      />
    ),
  };

  const onlineUserIds = new Set(
    (usersQuery.data ?? []).filter((member) => member.online).map((member) => member.id),
  );
  const rail = !isAuthenticated ? (
    <WorkspaceRail {...railCommon} channels={[]} channelsState="success" />
  ) : channelsQuery.isPending ? (
    <WorkspaceRail {...railCommon} channelsState="loading" />
  ) : channelsQuery.isError ? (
    <WorkspaceRail
      {...railCommon}
      channelsState="error"
      onRetry={() => void channelsQuery.refetch()}
    />
  ) : (
    <WorkspaceRail
      {...railCommon}
      channels={toRailChannels(channelsQuery.data ?? [], onlineUserIds)}
      channelsState="success"
    />
  );

  const paletteError =
    searchErrorCode === "SEARCH_CJK_SCALE_EXCEEDED"
      ? t.errors.search.cjkScaleExceeded
      : palette.error;

  // Wait for Better Auth session resolution before mounting SessionGuard —
  // otherwise `isAuthenticated=false` during the initial pending state
  // redirects signed-in users to signin (Codex R51 P1).
  if (!sessionReady) {
    return <WorkspaceSessionLoading label={nav.loading} />;
  }

  return (
    <UiWorkspaceShellClient
      isAuthenticated={isAuthenticated || isPublicWorkspaceRoute}
      onNavigate={(href) => router.push(href)}
      onRedirect={(href) => router.replace(href)}
      paletteLabels={{
        actions: palette.actions,
        empty: palette.empty,
        error: paletteError,
        groups: {
          actions: palette.groups.actions,
          navigation: palette.groups.navigation,
        },
        inputPlaceholder: palette.inputPlaceholder,
        loading: palette.loading,
        nav: nav.items,
        title: palette.title,
      }}
      rail={rail}
      rightPanel={railQueriesEnabled ? <OnlineUsersPanel enabled={railQueriesEnabled} compact={pathname === workspaceBase + "/traces" || pathname.startsWith(workspaceBase + "/traces/")} /> : undefined}
      sessionGuardLabels={{ redirecting: nav.loading }}
      signinHref={`/${locale}/signin`}
      useSearchResults={useWorkspaceSearchResults}
      workspaceBase={workspaceBase}
    >
      <CLFavoriteRedirectContext.Provider value={resolveCL}>{children}</CLFavoriteRedirectContext.Provider>
    </UiWorkspaceShellClient>
  );
}
