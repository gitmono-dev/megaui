// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useParams: () => ({ lang: "en" }) }));

import InboxPage from "@/app/[lang]/workspace/inbox/page";

let root: Root;
let container: HTMLDivElement;
let queryClient: QueryClient;
let read: boolean;
const notification = {
  id: "dm-1", kind: "dm", entityType: "chat_message", entityId: "message-1",
  url: "/chat/dm/1", summary: "Quanyi Ma: Hi", createdAt: "2026-01-01T00:00:00.000Z",
};

beforeEach(() => {
  read = false;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost");
    let data: unknown;
    if (url.pathname.endsWith("/unread-count")) data = { count: read ? 0 : 1 };
    else if (url.pathname.endsWith("/read") && init?.method === "POST") {
      read = true;
      data = { ok: true };
    } else {
      const unreadOnly = url.searchParams.get("filter")?.includes("unreadOnly");
      const items = read && unreadOnly ? [] : [{ ...notification, ...(read ? { readAt: "2026-01-01T01:00:00.000Z" } : {}) }];
      data = { items, total: items.length, offset: 0, limit: 50 };
    }
    return new Response(JSON.stringify({ data }), { headers: { "content-type": "application/json" } });
  }));
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  queryClient.clear();
  container.remove();
  vi.unstubAllGlobals();
});

async function waitFor(condition: () => boolean) {
  for (let attempt = 0; attempt < 100 && !condition(); attempt++) {
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); });
  }
  expect(condition()).toBe(true);
}

it("selects a direct message in the detail pane and keeps it after the unread list updates", async () => {
  await act(async () => root.render(createElement(QueryClientProvider, { client: queryClient }, createElement(InboxPage))));
  await waitFor(() => !!container.querySelector('[data-mega-inbox="row"] button'));
  expect(container.querySelector('[data-mega-inbox="row"]')?.textContent).toContain("Direct message");
  expect(container.querySelector('[data-mega-inbox="pane-empty"]')).not.toBeNull();
  await act(async () => container.querySelector<HTMLButtonElement>('[data-mega-inbox="filter-unread"]')!.click());
  await waitFor(() => !!container.querySelector('[data-mega-inbox="row"] button'));
  await act(async () => container.querySelector<HTMLButtonElement>('[data-mega-inbox="row"] button')!.click());
  await waitFor(() => read && !container.querySelector('[data-mega-inbox="row"]'));
  expect(container.querySelector('[data-mega-inbox="pane-title"]')?.textContent).toBe("Quanyi Ma: Hi");
  const link = container.querySelector('[data-mega-inbox="pane-title"] a[data-mega-inbox="pane-open"]');
  expect(link?.textContent).toBe("Quanyi Ma: Hi");
  expect(link?.getAttribute("href")).toBe("/en/workspace/chat/dm/1");
  expect(link?.getAttribute("title")).toBe("Open direct message");
  expect(container.querySelector('[data-mega-inbox="pane-actions"]')).toBeNull();
  expect(container.querySelector('[data-mega-inbox="row-open"]')).toBeNull();
});
