"use client";
import { useEffect, useState } from "react";
import { getBrowserNotificationState, subscribeBrowserNotifications, type BrowserNotificationState } from "@/lib/inbox-browser-notifications";

export function useBrowserNotificationState(): BrowserNotificationState {
  const [state, setState] = useState<BrowserNotificationState>({ permission: "unsupported", enabled: false, supported: false });
  useEffect(() => {
    const update = () => {
      const next = getBrowserNotificationState();
      setState((previous) => previous.supported === next.supported && previous.permission === next.permission && previous.enabled === next.enabled ? previous : next);
    };
    const unsubscribe = subscribeBrowserNotifications(update);
    update();
    return unsubscribe;
  }, []);
  return state;
}
