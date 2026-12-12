"use client";

export const BROWSER_NOTIFICATION_CHANGE = "megaui:browser-notifications-changed";
const ENABLED_KEY = "megaui:inbox-browser-notifications-enabled";
const CACHE_PREFIX = "megaui:inbox-notified-ids:";
const MAX_IDS = 200;
const memory = new Map<string, string[]>();
let memoryEnabled: boolean | undefined;

export type BrowserNotificationState = { permission: NotificationPermission | "unsupported"; enabled: boolean; supported: boolean };

export function getBrowserNotificationState(): BrowserNotificationState {
  if (typeof window === "undefined" || !("Notification" in window) || !window.Notification) return { permission: "unsupported", enabled: false, supported: false };
  const permission = window.Notification.permission;
  let enabled = true;
  try {
    const stored = window.localStorage.getItem(ENABLED_KEY);
    if (stored !== null) enabled = stored === "true";
    if (memoryEnabled !== undefined) enabled = memoryEnabled;
  } catch { enabled = memoryEnabled ?? true; }
  return { permission, enabled: permission === "granted" && enabled, supported: true };
}

function changed() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(BROWSER_NOTIFICATION_CHANGE));
}

export function setBrowserNotificationsEnabled(enabled: boolean) {
  try { window.localStorage.setItem(ENABLED_KEY, String(enabled)); memoryEnabled = undefined; } catch { memoryEnabled = enabled; }
  changed();
}

export async function requestBrowserNotificationPermission(): Promise<NotificationPermission | "unsupported"> {
  if (!getBrowserNotificationState().supported) return "unsupported";
  try {
    const permission = await new Promise<NotificationPermission>((resolve, reject) => {
      try {
        const result = window.Notification.requestPermission(resolve);
        if (result && typeof result.then === "function") result.then(resolve, reject);
      } catch {
        try { window.Notification.requestPermission().then(resolve, reject); } catch (error) { reject(error); }
      }
    });
    if (permission === "granted") setBrowserNotificationsEnabled(true);
    else changed();
    return permission;
  } catch {
    changed();
    return getBrowserNotificationState().permission;
  }
}

export function subscribeBrowserNotifications(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(BROWSER_NOTIFICATION_CHANGE, listener);
  window.addEventListener("storage", listener);
  window.addEventListener("focus", listener);
  return () => {
    window.removeEventListener(BROWSER_NOTIFICATION_CHANGE, listener);
    window.removeEventListener("storage", listener);
    window.removeEventListener("focus", listener);
  };
}

export function readNotifiedIds(userId: string): string[] {
  const key = CACHE_PREFIX + userId;
  try {
    const raw = window.localStorage.getItem(key);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) return [...new Set([...parsed.filter((id): id is string => typeof id === "string"), ...(memory.get(key) ?? [])])].slice(-MAX_IDS);
    }
    return memory.get(key) ?? [];
  } catch { /* Fall back to memory when storage is unavailable. */ }
  return memory.get(key) ?? [];
}

export function rememberNotifiedIds(userId: string, ids: string[]) {
  const key = CACHE_PREFIX + userId;
  const all = [...new Set([...readNotifiedIds(userId), ...ids])].slice(-MAX_IDS);
  try { window.localStorage.setItem(key, JSON.stringify(all)); memory.delete(key); } catch { memory.set(key, all); }
}

/** Serialize claims between tabs where Web Locks are available; storage remains a best-effort fallback. */
export async function claimNotifiedIds(userId: string, ids: string[]): Promise<string[]> {
  const claim = () => {
    const seen = new Set(readNotifiedIds(userId));
    const fresh = ids.filter((id) => !seen.has(id));
    rememberNotifiedIds(userId, fresh);
    return fresh;
  };
  if (typeof navigator !== "undefined" && navigator.locks?.request) {
    try { return await navigator.locks.request(CACHE_PREFIX + userId, claim); } catch { return claim(); }
  }
  return claim();
}

export function showBrowserNotification(title: string, options: NotificationOptions, onClick: () => void) {
  try {
    const notification = new window.Notification(title, options);
    notification.onclick = () => {
      try { window.focus(); } catch { /* Focus can be denied by the browser. */ }
      try { notification.close(); } catch { /* Navigation should still work. */ }
      onClick();
    };
  } catch { /* Platform notifications may be unavailable despite permission. */ }
}
