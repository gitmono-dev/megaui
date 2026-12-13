import { CHAT_IMAGE_MARKER, chatImagePreview } from "@megaui/core";

/** The flat notification envelope returned by the Inbox API. */
export type EngineNotification = {
  id: string;
  kind: string;
  entityType: string;
  entityId: string;
  url: string;
  summary: string;
  readAt?: string;
  createdAt: string;
};

export type NotificationPage = {
  items: EngineNotification[];
  total: number;
  offset: number;
  limit: number;
};

export function inboxSummary(item: EngineNotification, imageLabel: string = CHAT_IMAGE_MARKER): string {
  if (item.entityType !== "chat_message" && item.kind !== "dm") return item.summary;
  return chatImagePreview(item.summary).replaceAll(CHAT_IMAGE_MARKER, () => imageLabel);
}

/** Resolve only paths within this locale's workspace; reject ambiguous URL syntax. */
export function hrefFor(notification: EngineNotification, workspaceBase: string): string {
  const fallback = `${workspaceBase}/inbox`;
  const raw = notification.url;
  if (!raw || [...raw].some((char) => char === "\\" || char.charCodeAt(0) <= 32 || char.charCodeAt(0) === 127) || /%(?:2f|5c|00)/i.test(raw) || raw.startsWith("//") || /^[a-z][a-z\d+.-]*:/i.test(raw)) return fallback;
  let path: string;
  if (raw === workspaceBase || raw.startsWith(`${workspaceBase}/`) || raw.startsWith(`${workspaceBase}?`) || raw.startsWith(`${workspaceBase}#`)) path = raw;
  else if (raw === "/workspace" || raw.startsWith("/workspace/") || raw.startsWith("/workspace?") || raw.startsWith("/workspace#")) path = `/${workspaceBase.split("/")[1]}${raw}`;
  else if (/^\/[a-z]{2}(?:-[a-z]{2})?\/workspace(?:[/?#]|$)/i.test(raw)) return fallback;
  else path = `${workspaceBase}/${raw.replace(/^\//, "")}`;
  try {
    const resolved = new URL(path, "https://megaui.invalid");
    if (resolved.origin !== "https://megaui.invalid" || (resolved.pathname !== workspaceBase && !resolved.pathname.startsWith(`${workspaceBase}/`))) return fallback;
    return `${resolved.pathname}${resolved.search}${resolved.hash}`;
  } catch {
    return fallback;
  }
}
