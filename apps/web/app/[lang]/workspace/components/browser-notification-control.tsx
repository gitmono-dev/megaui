"use client";
import { useId } from "react";
import { useBrowserNotificationState } from "@/hooks/use-browser-notification-state";
import { requestBrowserNotificationPermission, setBrowserNotificationsEnabled } from "@/lib/inbox-browser-notifications";
import { useTranslation } from "@/hooks/use-translation";

export function BrowserNotificationControl({ location }: { location: "inbox" | "settings" }) {
  const state = useBrowserNotificationState();
  const hintId = useId();
  const { t } = useTranslation();
  const text = t.workspace.inbox.browserNotify;
  const label = state.permission === "unsupported" ? text.unsupported : state.permission === "denied" ? text.blocked : state.permission === "default" ? text.enable : state.enabled ? text.on : text.paused;
  return <span data-mega-browser-notification="control"><button
    data-mega-inbox={location === "inbox" ? "browser-notify" : undefined}
    data-mega-settings={location === "settings" ? "browser-notifications-control" : undefined}
    aria-describedby={state.permission === "denied" ? hintId : undefined}
    aria-pressed={state.permission === "granted" ? state.enabled : undefined}
    disabled={state.permission === "unsupported" || state.permission === "denied"}
    title={state.permission === "denied" ? text.blockedHint : undefined}
    onClick={() => state.permission === "default" ? void requestBrowserNotificationPermission() : setBrowserNotificationsEnabled(!state.enabled)}
    type="button"
  >{label}</button>{state.permission === "denied" ? <span data-mega-browser-notification="hint" id={hintId}>{text.blockedHint}</span> : null}</span>;
}
