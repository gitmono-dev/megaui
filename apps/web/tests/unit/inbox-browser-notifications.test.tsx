// @vitest-environment happy-dom
import { act, createElement, StrictMode, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { megaQueryKeys } from "@megaui/ui/query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useParams: () => ({ lang: "en" }) }));
import { useInboxBrowserNotifications } from "@/hooks/use-inbox-browser-notifications";
import { useBrowserNotificationState } from "@/hooks/use-browser-notification-state";
import InboxPage from "@/app/[lang]/workspace/inbox/page";
import { NotificationsSection } from "@/app/[lang]/workspace/settings/components/notifications-section";
import { getBrowserNotificationState, readNotifiedIds, rememberNotifiedIds, requestBrowserNotificationPermission, setBrowserNotificationsEnabled } from "@/lib/inbox-browser-notifications";
import { hrefFor, type EngineNotification } from "@/lib/inbox-notifications";

let permission: NotificationPermission;
let created: FakeNotification[];
class FakeNotification {
  static get permission() { return permission; }
  static requestPermission = vi.fn(async (callback?: NotificationPermissionCallback) => { permission = "granted"; callback?.(permission); return permission; });
  onclick: (() => void) | null = null;
  close = vi.fn();
  constructor(public title: string, public options: NotificationOptions) { created.push(this); }
}
const item = (id: string): EngineNotification => ({ id, kind: "dm", entityType: "chat_message", entityId: id, url: `/dm/${id}`, summary: `Message ${id}`, createdAt: `2026-01-01T00:00:${id.padStart(2, "0")}.000Z` });
const page = (items: EngineNotification[], total = items.length) => ({ items, total, limit: 20, offset: 0 });
let serverItems: EngineNotification[];
let serverTotal: number | undefined;
let failNotificationRequests: boolean;
let root: Root;
let container: HTMLDivElement;
let client: QueryClient;
const navigate = vi.fn();
const focus = vi.fn();

function Watcher({ userId = "one", enabled = true }: { userId?: string; enabled?: boolean }) {
  useInboxBrowserNotifications({ enabled, userId, siteName: "Mega", workspaceBase: "/en/workspace", kindTitles: { dm: "Direct message" }, labels: { inboxTitle: "Inbox", fallbackKind: "Notification", batchBody: "{count} new · {summary}" }, onNavigate: navigate });
  return null;
}
function render(node: ReactNode) {
  return act(async () => root.render(createElement(QueryClientProvider, { client }, node)));
}
async function waitFor(check: () => boolean) {
  for (let n = 0; n < 150 && !check(); n++) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); });
  expect(check()).toBe(true);
}
async function waitForBaseline(target = client) {
  await waitFor(() => {
    const state = target.getQueryState(megaQueryKeys.notifications({ unreadOnly: true }));
    return state?.status === "success" && state.fetchStatus === "idle" && state.dataUpdateCount > 0;
  });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 15)); });
}
async function update(items: EngineNotification[], total = items.length) {
  serverItems = items;
  serverTotal = total;
  await act(async () => { client.setQueryData(megaQueryKeys.notifications({ unreadOnly: true }), page(items, total)); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)); });
}

beforeEach(() => {
  permission = "granted";
  created = [];
  serverItems = [item("1")];
  serverTotal = undefined;
  failNotificationRequests = false;
  navigate.mockReset(); focus.mockReset();
  window.localStorage.clear();
  vi.stubGlobal("Notification", FakeNotification);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(window, "focus").mockImplementation(focus);
  setBrowserNotificationsEnabled(true);
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), "http://localhost");
    if (url.pathname.endsWith("/notifications") && failNotificationRequests) {
      return new Response(JSON.stringify({ error: { code: "INTERNAL", message: "temporary" } }), { status: 500, headers: { "content-type": "application/json" } });
    }
    let data: unknown = page(serverItems, serverTotal ?? serverItems.length);
    if (url.pathname.endsWith("unread-count")) data = { count: serverItems.length };
    if (url.pathname.endsWith("/user/notifications")) data = { settings: { enabled: true }, preferences: [] };
    return new Response(JSON.stringify({ data }), { headers: { "content-type": "application/json" } });
  }));
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  client.clear(); container.remove();
  vi.restoreAllMocks(); vi.unstubAllGlobals();
});

describe("workspace browser notifications", () => {
  it("suppresses the baseline, alerts in visible and hidden tabs, navigates, and deduplicates", async () => {
    await render(createElement(StrictMode, null, createElement(Watcher)));
    await waitForBaseline();
    expect(created).toHaveLength(0);
    expect(readNotifiedIds("one")).toEqual([]);
    await update([item("2"), item("1")]);
    await waitFor(() => created.length === 1);
    expect(created[0]?.title).toBe("Mega · Direct message");
    expect(created[0]?.options).toMatchObject({ body: "Message 2", tag: "megaui-inbox-2" });
    created[0]?.onclick?.();
    expect(focus).toHaveBeenCalled();
    expect(created[0]?.close).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith("/en/workspace/dm/2");
    await update([item("2"), item("1")]);
    rememberNotifiedIds("one", ["3"]); // another tab claimed it
    await update([item("3"), item("2"), item("1")]);
    expect(created).toHaveLength(1);
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    await update([item("4"), item("3"), item("2"), item("1")]);
    await waitFor(() => created.length === 2);
    delete (document as unknown as { visibilityState?: string }).visibilityState;
  });

  it("collapses bursts and resets the baseline when the user signs out or changes", async () => {
    await render(createElement(Watcher));
    await waitForBaseline();
    const latest = { ...item("5"), summary: "Deploy $& and $' are literal" };
    await update([latest, item("4"), item("3"), item("2"), item("1")]);
    await waitFor(() => created.length === 1);
    expect(created[0]?.options).toMatchObject({ tag: "megaui-inbox-batch", body: "4 new · Deploy $& and $' are literal" });
    created[0]?.onclick?.();
    expect(navigate).toHaveBeenCalledWith("/en/workspace/inbox");
    await render(createElement(Watcher, { enabled: false }));
    serverItems = [item("6")];
    await render(createElement(Watcher, { userId: "two" }));
    await waitFor(() => client.getQueryData<{ items: EngineNotification[] }>(megaQueryKeys.notifications({ unreadOnly: true }))?.items[0]?.id === "6");
    await waitForBaseline();
    expect(created).toHaveLength(1);
    await update([item("7"), item("6")]);
    await waitFor(() => created.length === 2);
  });

  it("supports permission requests, toggling and disabled states in Inbox and Settings", async () => {
    permission = "default";
    await render(createElement(InboxPage));
    await waitFor(() => !!container.querySelector('[data-mega-inbox="browser-notify"]'));
    const control = () => container.querySelector<HTMLButtonElement>('[data-mega-inbox="browser-notify"]')!;
    expect(control().textContent).toBe("Enable browser notifications");
    await act(async () => { control().click(); await Promise.resolve(); });
    await waitFor(() => control().textContent === "Browser notifications on");
    await act(async () => control().click());
    expect(control().textContent).toBe("Browser notifications paused");
    await render(createElement(NotificationsSection));
    await waitFor(() => !!container.querySelector('[data-mega-settings="browser-notifications"]'));
    const settingsButton = () => container.querySelector<HTMLButtonElement>('[data-mega-settings="browser-notifications-control"]')!;
    expect(settingsButton().textContent).toBe("Browser notifications paused");
    await act(async () => settingsButton().click());
    expect(settingsButton().textContent).toBe("Browser notifications on");
    permission = "denied";
    await act(async () => window.dispatchEvent(new Event("focus")));
    expect(settingsButton().disabled).toBe(true);
    expect(settingsButton().textContent).toBe("Browser notifications blocked");
    const hintId = settingsButton().getAttribute("aria-describedby");
    expect(hintId).toBeTruthy();
    expect(container.querySelector(`[id="${hintId}"]`)?.textContent).toContain("Allow notifications");
    expect(container.querySelector("h1")!.compareDocumentPosition(container.querySelector("h2")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    vi.stubGlobal("Notification", undefined);
    await act(async () => window.dispatchEvent(new Event("focus")));
    expect(settingsButton().textContent).toBe("Browser notifications unsupported");
    expect(settingsButton().disabled).toBe(true);
  });

  it("does not alert when older unread items slide into a truncated page", async () => {
    serverItems = Array.from({ length: 20 }, (_, index) => item(String(25 - index)));
    serverTotal = 25;
    await render(createElement(Watcher));
    await waitForBaseline();
    await update(Array.from({ length: 20 }, (_, index) => item(String(24 - index))), 24);
    expect(created).toHaveLength(0);
    expect(readNotifiedIds("one")).toEqual([]);
    // The floor remains in effect after the backlog is no longer truncated.
    await update([item("4"), item("3"), item("2"), item("1")], 4);
    expect(created).toHaveLength(0);
    await update([item("26"), item("4"), item("3"), item("2"), item("1")], 5);
    await waitFor(() => created.length === 1);
    expect(created[0]?.options.tag).toBe("megaui-inbox-26");
  });

  it("does not let another tab's baseline claim a new item before this tab polls", async () => {
    await render(createElement(Watcher));
    await waitForBaseline();
    serverItems = [item("2"), item("1")];
    const otherClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const otherContainer = document.createElement("div");
    document.body.append(otherContainer);
    const otherRoot = createRoot(otherContainer);
    try {
      await act(async () => otherRoot.render(createElement(QueryClientProvider, { client: otherClient }, createElement(Watcher))));
      await waitForBaseline(otherClient);
      expect(readNotifiedIds("one")).toEqual([]);
      await update(serverItems);
      await waitFor(() => created.length === 1);
      expect(created[0]?.options.tag).toBe("megaui-inbox-2");
    } finally {
      await act(async () => otherRoot.unmount());
      otherClient.clear();
      otherContainer.remove();
    }
  });

  it("uses the first successful poll after an initial error as the baseline", async () => {
    failNotificationRequests = true;
    await render(createElement(Watcher));
    await waitFor(() => client.getQueryState(megaQueryKeys.notifications({ unreadOnly: true }))?.status === "error");
    failNotificationRequests = false;
    serverItems = [item("2"), item("1")];
    await act(async () => { await client.refetchQueries({ queryKey: megaQueryKeys.notifications({ unreadOnly: true }), exact: true }); });
    await waitForBaseline();
    expect(created).toHaveLength(0);
    await update([item("3"), item("2"), item("1")]);
    await waitFor(() => created.length === 1);
    expect(created[0]?.options.tag).toBe("megaui-inbox-3");
  });

  it("does not rerender on unrelated storage and focus events", async () => {
    let renders = 0;
    function Probe() {
      const state = useBrowserNotificationState();
      renders++;
      return createElement("span", { "data-state": state.permission });
    }
    await render(createElement(Probe));
    await waitFor(() => container.querySelector("[data-state]")?.getAttribute("data-state") === "granted");
    // Allow React's state queue to settle before measuring the next updates.
    await act(async () => window.dispatchEvent(new Event("focus")));
    const settledRenders = renders;
    await act(async () => {
      window.dispatchEvent(new Event("storage"));
      window.dispatchEvent(new Event("focus"));
    });
    expect(renders).toBe(settledRenders);
  });

  it("supports legacy callback permission and storage failures", async () => {
    permission = "default";
    FakeNotification.requestPermission.mockImplementationOnce(((callback: NotificationPermissionCallback) => { permission = "granted"; callback(permission); }) as typeof FakeNotification.requestPermission);
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    expect(await requestBrowserNotificationPermission()).toBe("granted");
    expect(getBrowserNotificationState().enabled).toBe(true);
    rememberNotifiedIds("storage-failure", ["x"]);
    expect(readNotifiedIds("storage-failure")).toEqual(["x"]);
  });
});

it("keeps notification links inside the current workspace", () => {
  const base = "/en/workspace";
  for (const url of ["https://evil.test/", "//evil.test", "javascript:alert(1)", "data:text/html,hi", "/workspace/../../outside", "/%2f%2fevil.test", "\\\\evil.test"]) {
    expect(hrefFor({ ...item("1"), url }, base)).toBe(`${base}/inbox`);
  }
  expect(hrefFor({ ...item("1"), url: "/workspace/dm/alice?x=1" }, base)).toBe(`${base}/dm/alice?x=1`);
});
