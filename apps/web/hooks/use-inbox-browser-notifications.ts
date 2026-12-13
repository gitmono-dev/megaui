"use client";
import { useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { megaGet, megaQueryKeys } from "@megaui/ui/query";
import { useBrowserNotificationState } from "@/hooks/use-browser-notification-state";
import { claimNotifiedIds, getBrowserNotificationState, showBrowserNotification } from "@/lib/inbox-browser-notifications";
import { hrefFor, inboxSummary, type NotificationPage } from "@/lib/inbox-notifications";

type Options = {
  enabled: boolean;
  userId?: string | null;
  siteName: string;
  workspaceBase: string;
  kindTitles: Record<string, string>;
  labels: { inboxTitle: string; fallbackKind: string; batchBody: string; image?: string };
  onNavigate: (href: string) => void;
};

type Baseline = {
  userId: string;
  ids: Set<string>;
  // Retain the initial floor even after the list ceases to be truncated: older
  // unread items can continue sliding into the first page as others are read.
  floorMs: number | null;
};
type BaselineFence = { userId: string; updateCount: number };

export function useInboxBrowserNotifications(options: Options) {
  const { enabled, userId } = options;
  const state = useBrowserNotificationState();
  const active = Boolean(enabled && userId && state.enabled);
  const current = useRef(options);
  current.current = options;
  const client = useQueryClient();
  const baseline = useRef<Baseline | null>(null);
  const fence = useRef<BaselineFence | null>(null);
  const query = useQuery({
    queryKey: megaQueryKeys.notifications({ unreadOnly: true }),
    queryFn: () => megaGet<NotificationPage>("notifications", { filter: JSON.stringify({ unreadOnly: true }) }),
    enabled: active,
    refetchInterval: 15_000,
    refetchIntervalInBackground: true,
  });
  const refetch = query.refetch;

  useEffect(() => {
    baseline.current = null;
    fence.current = null;
    if (!active || !userId) return;
    let cancelled = false;
    // Fence off cached and in-flight data from a previous signed-in user.
    void (async () => {
      const key = megaQueryKeys.notifications({ unreadOnly: true });
      await client.cancelQueries({ queryKey: key, exact: true });
      if (cancelled) return;
      fence.current = { userId, updateCount: client.getQueryState(key)?.dataUpdateCount ?? 0 };
      // React Query continues polling after errors; the first successful result
      // past the fence establishes the baseline in the effect below.
      void refetch();
    })();
    return () => { cancelled = true; fence.current = null; baseline.current = null; };
  }, [active, userId, client, refetch]);

  useEffect(() => {
    if (!active || !userId || !query.isSuccess || query.isPlaceholderData || !query.data) return;
    const key = megaQueryKeys.notifications({ unreadOnly: true });
    if (client.getQueryData(key) !== query.data) return;
    let seen = baseline.current;
    if (!seen) {
      const marker = fence.current;
      if (!marker || marker.userId !== userId || (client.getQueryState(key)?.dataUpdateCount ?? 0) <= marker.updateCount) return;
      const times = query.data.items.map((item) => Date.parse(item.createdAt)).filter(Number.isFinite);
      seen = {
        userId,
        ids: new Set(query.data.items.map((item) => item.id)),
        floorMs: query.data.total > query.data.items.length && times.length ? Math.min(...times) : null,
      };
      // Baselines are tab-local. Shared claims represent notifications actually
      // considered for emission, never unread items merely observed at startup.
      baseline.current = seen;
      return;
    }
    if (seen.userId !== userId) return;
    const fresh = query.data.items.filter((item) => {
      if (seen.ids.has(item.id)) return false;
      seen.ids.add(item.id);
      const timestamp = Date.parse(item.createdAt);
      return seen.floorMs === null || !Number.isFinite(timestamp) || timestamp > seen.floorMs;
    });
    if (!fresh.length) return;
    void client.invalidateQueries({ queryKey: ["mega", "notifications"] });
    void client.invalidateQueries({ queryKey: megaQueryKeys.notificationUnreadCount() });
    void (async () => {
      const claimed = new Set(await claimNotifiedIds(userId, fresh.map((item) => item.id)));
      if (baseline.current !== seen || !getBrowserNotificationState().enabled || current.current.userId !== userId || !current.current.enabled) return;
      const items = fresh.filter((item) => claimed.has(item.id)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      if (!items.length) return;
      const { siteName, workspaceBase, kindTitles, labels, onNavigate } = current.current;
      if (items.length > 3) {
        showBrowserNotification(`${siteName} · ${labels.inboxTitle}`, {
          body: labels.batchBody.replace("{count}", () => String(items.length)).replace("{summary}", () => inboxSummary(items[0]!, labels.image)),
          tag: "megaui-inbox-batch",
        }, () => onNavigate(`${workspaceBase}/inbox`));
      } else {
        for (const item of items) showBrowserNotification(`${siteName} · ${kindTitles[item.kind] ?? labels.fallbackKind}`, {
          body: inboxSummary(item, labels.image), tag: `megaui-inbox-${item.id}`,
        }, () => onNavigate(hrefFor(item, workspaceBase)));
      }
    })();
  }, [active, userId, query.data, query.dataUpdatedAt, query.fetchStatus, query.isSuccess, query.isPlaceholderData, client]);
}
